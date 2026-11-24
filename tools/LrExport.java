import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.DataFormatException;
import java.util.zip.Inflater;

/**
 * Writes the Lightroom look profiles (LR/<brand>/*.xmp, Camera Raw "Look" presets with an RGBTable)
 * as one lr.js for the web page. Each look keeps its full 3D table as 16-bit values
 * (ProPhoto RGB, gamma 1.8; red slowest, then green, then blue; R, G, B per entry; little-endian, base64).
 * tools/make-lr.html writes the same file, byte for byte.
 *
 * Needs Java 11 or newer, no compiling:
 *   java LrExport.java <LR dir> <out lr.js>
 */
public class LrExport {
    // brands in this order first, any other brand after them by name.
    // Within a brand, files in FILE_ORDER first (in that order), the rest by name.
    // tools/make-lr.html has the same lists.
    static final List<String> BRAND_ORDER = Arrays.asList("Leica", "Ricoh", "Fujifilm", "Kodak");
    static final List<String> FILE_ORDER = Arrays.asList("Ricoh/ricoh-negative.xmp", "Ricoh/ricoh-positive.xmp", "Ricoh/ricoh-vivid.xmp",
            "Fujifilm/provia.xmp", "Fujifilm/velvia.xmp", "Fujifilm/reala-ace.xmp");

    static int rank(String path) {
        int i = BRAND_ORDER.indexOf(path.substring(0, path.indexOf('/')));
        return i < 0 ? BRAND_ORDER.size() : i;
    }

    static int fileRank(String path) {
        int i = FILE_ORDER.indexOf(path);
        return i < 0 ? FILE_ORDER.size() : i;
    }

    static final String DIGITS = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ.-:+=^!/*?`'|()[]{}@%$#";

    public static void main(String[] args) throws Exception {
        if (args.length < 2) {
            System.err.println("usage: java LrExport.java <LR dir> <out lr.js>");
            System.exit(2);
        }
        File root = new File(args[0]);
        List<String> paths = new ArrayList<>();   // "<brand>/<file>.xmp"
        File[] dirs = root.listFiles();
        if (dirs == null) throw new IOException("not a folder: " + root);
        for (File dir : dirs) {
            File[] fs = dir.isDirectory() ? dir.listFiles() : null;
            if (fs == null) continue;
            for (File f : fs) if (f.isFile() && f.getName().toLowerCase(Locale.ROOT).endsWith(".xmp")) paths.add(dir.getName() + "/" + f.getName());
        }
        paths.sort((a, b) -> rank(a) != rank(b) ? rank(a) - rank(b)
                : fileRank(a) != fileRank(b) ? fileRank(a) - fileRank(b) : a.compareTo(b));
        StringBuilder js = new StringBuilder("// Made by LrExport from LR/*.xmp (Lightroom look profiles). Fields: name, brand, kind, table size,"
                + " table (base64 u16 RGB, ProPhoto gamma 1.8, red slowest)\n");
        js.append("window.LR_FILMS = [\n");
        for (String p : paths) {
            String text = new String(Files.readAllBytes(new File(root, p).toPath()), StandardCharsets.UTF_8);
            String brand = p.substring(0, p.indexOf('/'));
            try {
                js.append(entry(text, brand));
            } catch (Exception e) {
                throw new IOException(p + ": " + e.getMessage(), e);
            }
        }
        js.append("];\n");
        Writer w = new OutputStreamWriter(new FileOutputStream(args[1]), StandardCharsets.UTF_8);
        w.write(js.toString());
        w.close();
        System.out.println(paths.size() + " looks written to " + args[1]);
    }

    static String entry(String xmp, String brand) throws IOException, DataFormatException {
        Matcher id = Pattern.compile("crs:RGBTable=\"([0-9A-Fa-f]+)\"").matcher(xmp);
        if (!id.find()) throw new IOException("no crs:RGBTable");
        Matcher tab = Pattern.compile("crs:Table_" + id.group(1) + "=\"([^\"]*)\"").matcher(xmp);
        if (!tab.find()) throw new IOException("no crs:Table_" + id.group(1));
        Matcher nm = Pattern.compile("<crs:Name>[\\s\\S]*?<rdf:li[^>]*>([\\s\\S]*?)</rdf:li>").matcher(xmp);
        String name = nm.find() ? unescape(nm.group(1)).trim() : "";
        // the brand goes in b ("LR_<brand>"), so drop it from the front of the name
        if (name.toLowerCase(Locale.ROOT).startsWith(brand.toLowerCase(Locale.ROOT) + " ")) name = name.substring(brand.length() + 1).trim();

        // Adobe's base-85 text, then a little-endian u32 size and zlib data
        byte[] packed = base85(unescape(tab.group(1)).replaceAll("\\s", ""));
        if (packed.length < 5) throw new IOException("table too short");
        int size = u32(packed, 0);
        Inflater inf = new Inflater();
        inf.setInput(packed, 4, packed.length - 4);
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] buf = new byte[65536];
        while (!inf.finished()) {
            int k = inf.inflate(buf);
            if (k == 0 && (inf.needsInput() || inf.needsDictionary())) throw new IOException("broken zlib data");
            bo.write(buf, 0, k);
        }
        inf.end();
        byte[] raw = bo.toByteArray();
        if (raw.length != size) throw new IOException("table size " + raw.length + ", expected " + size);

        // magic 1, version 1, dimensions 3, divisions; then int16 deltas from the identity; then the colour space
        if (raw.length < 16 || u32(raw, 0) != 1 || u32(raw, 4) != 1 || u32(raw, 8) != 3) throw new IOException("not a 3D RGB table");
        int d = u32(raw, 12), n = d * d * d;
        if (d < 2 || d > 64 || raw.length < 16 + n * 6 + 12) throw new IOException("bad table size " + d);
        int tail = 16 + n * 6;
        if (u32(raw, tail) != 2 || u32(raw, tail + 4) != 2)
            throw new IOException("only ProPhoto RGB with gamma 1.8 tables are supported (primaries " + u32(raw, tail) + ", gamma " + u32(raw, tail + 4) + ")");
        byte[] t = new byte[n * 6];
        int q = 16;
        for (int r = 0; r < d; r++)
            for (int g = 0; g < d; g++)
                for (int b = 0; b < d; b++) {
                    int[] idx = {r, g, b};
                    for (int c = 0; c < 3; c++) {
                        int nominal = (idx[c] * 0xFFFF + (d >> 1)) / (d - 1);
                        int v = (nominal + (short) ((raw[q] & 255) | (raw[q + 1] << 8))) & 0xFFFF;
                        t[q - 16] = (byte) v;
                        t[q - 15] = (byte) (v >> 8);
                        q += 2;
                    }
                }
        return " {n:" + str(name) + ",b:" + str("LR_" + brand) + ",k:\"\",d:" + d + ",t:\"" + Base64.getEncoder().encodeToString(t) + "\"},\n";
    }

    /** Every 5 characters hold 4 bytes as a little-endian base-85 number; a short last group holds one byte less than its length. */
    static byte[] base85(String s) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        for (int i = 0; i < s.length(); i += 5) {
            int end = Math.min(i + 5, s.length());
            long x = 0, m = 1;
            for (int j = i; j < end; j++) {
                int v = DIGITS.indexOf(s.charAt(j));
                if (v < 0) throw new IOException("bad character in table: " + s.charAt(j));
                x += v * m;
                m *= 85;
            }
            for (int k = 0; k < end - i - 1; k++) {
                out.write((int) (x & 255));
                x >>= 8;
            }
        }
        return out.toByteArray();
    }

    static int u32(byte[] b, int p) {
        return (b[p] & 255) | (b[p + 1] & 255) << 8 | (b[p + 2] & 255) << 16 | (b[p + 3] & 255) << 24;
    }

    static String unescape(String s) {
        return s.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&amp;", "&");
    }

    static String str(String s) {
        return "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\"";
    }
}
