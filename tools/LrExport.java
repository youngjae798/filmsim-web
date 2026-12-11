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
 * (ProPhoto RGB, gamma 1.8; red slowest, then green, then blue; R, G, B per entry; little-endian, base64),
 * smoothed to take out grid-step wobbles (see SMOOTH).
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
    static final List<String> FILE_ORDER = Arrays.asList("Leica/leica-m9-standard.xmp", "Leica/leica-m9-embedded.xmp", "Leica/leica-m10r-standard.xmp",
    "Ricoh/ricoh-positive.xmp", "Ricoh/ricoh-vivid.xmp", "Ricoh/ricoh-negative.xmp", "Ricoh/ricoh-hard-monotone.xmp",
    "Fujifilm/provia.xmp", "Fujifilm/velvia.xmp", "Fujifilm/reala-ace.xmp", "Fujifilm/pro-neg-hi.xmp", "Fujifilm/cc.xmp",
    "Kodak/portra400-b.xmp");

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
                + " table (base64 u16 RGB, ProPhoto gamma 1.8, red slowest, smoothed)\n");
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
        boolean rec2020 = u32(raw, tail) == 4 && u32(raw, tail + 4) == 4;
        if (!rec2020 && (u32(raw, tail) != 2 || u32(raw, tail + 4) != 2))
            throw new IOException("only ProPhoto RGB gamma 1.8 and Rec. 2020 (code 4) tables are supported (primaries " + u32(raw, tail) + ", gamma " + u32(raw, tail + 4) + ")");
        double[] v = new double[n * 3];
        int q = 16;
        for (int r = 0; r < d; r++)
            for (int g = 0; g < d; g++)
                for (int b = 0; b < d; b++) {
                    int[] idx = {r, g, b};
                    for (int c = 0; c < 3; c++) {
                        int nominal = (idx[c] * 0xFFFF + (d >> 1)) / (d - 1);
                        v[(q - 16) / 2] = (nominal + (short) ((raw[q] & 255) | (raw[q + 1] << 8))) & 0xFFFF;
                        q += 2;
                    }
                }
        if (rec2020) v = fromRec2020(v, d);
        for (int pass = 0; pass < SMOOTH_PASSES; pass++)
            for (int axis = 0; axis < 3; axis++) v = smooth(v, d, axis);
        limitFall(v, d);
        byte[] t = new byte[n * 6];
        for (int i = 0; i < n * 3; i++) {
            int x = (int) Math.floor(Math.min(65535, Math.max(0, v[i])) + 0.5);
            t[2 * i] = (byte) x;
            t[2 * i + 1] = (byte) (x >> 8);
        }
        return " {n:" + str(name) + ",b:" + str("LR_" + brand) + ",k:\"\",d:" + d + ",t:\"" + Base64.getEncoder().encodeToString(t) + "\"},\n";
    }

    // Tables from Cobalt-Image (primaries 4, gamma 4) are in Rec. 2020 with the BT.709/2020 curve (4.5 v below 0.018,
    // 1.0993 v^0.45 - 0.0993 above); the page only reads ProPhoto RGB with gamma 1.8. So each ProPhoto grid point is taken
    // to Rec. 2020 (white-preserving matrix, out of range clipped to 0..1, as Camera Raw clips), looked up in the table
    // with trilinear interpolation, and taken back. The look is the table's; only the grid is new. The coding of "4" is
    // measured by others, not documented by Adobe (see LR/README.md). Uses StrictMath so tools/make-lr.html (Math.pow) matches.
    static final double[] PRO_TO_2020 = {1.20057829945, -0.0574594017959, -0.143118897652,
            -0.0699248319329, 1.08060720511, -0.0106823731784, 0.00553660045796, -0.0407763935657, 1.03523979311};
    static final double[] REC2020_TO_PRO = {0.835238682269, 0.0487885567800, 0.115972760951,
            0.0540241983118, 0.928921807792, 0.0170539938967, -0.00233904348968, 0.0363277751984, 0.966011268291};

    static double oetf(double l) { return l < 0.018 ? 4.5 * l : 1.0993 * StrictMath.pow(l, 0.45) - 0.0993; }
    static double eotf(double e) { return e < 0.081 ? e / 4.5 : StrictMath.pow((e + 0.0993) / 1.0993, 1 / 0.45); }
    static double clip01(double x) { return x < 0 ? 0 : x > 1 ? 1 : x; }

    static double[] fromRec2020(double[] v, int d) {
        double[] out = new double[v.length];
        double[] pos = new double[3];
        double[] lin = new double[3];
        double[] o = new double[3];
        for (int r = 0; r < d; r++)
            for (int g = 0; g < d; g++)
                for (int b = 0; b < d; b++) {
                    int[] idx = {r, g, b};
                    for (int c = 0; c < 3; c++) lin[c] = StrictMath.pow((double) idx[c] / (d - 1), 1.8);
                    for (int c = 0; c < 3; c++) {
                        double s = PRO_TO_2020[c * 3] * lin[0] + PRO_TO_2020[c * 3 + 1] * lin[1] + PRO_TO_2020[c * 3 + 2] * lin[2];
                        pos[c] = oetf(clip01(s)) * (d - 1);
                    }
                    int[] i0 = new int[3];
                    double[] w = new double[3];
                    for (int c = 0; c < 3; c++) {
                        i0[c] = Math.min(d - 2, (int) Math.floor(pos[c]));
                        w[c] = pos[c] - i0[c];
                    }
                    o[0] = o[1] = o[2] = 0;
                    for (int k = 0; k < 8; k++) {
                        int dr = k & 1, dg = (k >> 1) & 1, db = (k >> 2) & 1;
                        double wt = (dr == 1 ? w[0] : 1 - w[0]) * (dg == 1 ? w[1] : 1 - w[1]) * (db == 1 ? w[2] : 1 - w[2]);
                        int at = (((i0[0] + dr) * d + i0[1] + dg) * d + i0[2] + db) * 3;
                        for (int c = 0; c < 3; c++) o[c] += wt * v[at + c] / 65535.0;
                    }
                    for (int c = 0; c < 3; c++) o[c] = eotf(clip01(o[c]));
                    int at = ((r * d + g) * d + b) * 3;
                    for (int c = 0; c < 3; c++) {
                        double s = REC2020_TO_PRO[c * 3] * o[0] + REC2020_TO_PRO[c * 3 + 1] * o[1] + REC2020_TO_PRO[c * 3 + 2] * o[2];
                        out[at + c] = StrictMath.pow(clip01(s), 1 / 1.8) * 65535.0;
                    }
                }
        return out;
    }

    // The tables wobble from grid point to grid point in places (dark saturated blues most of all), so a smooth gradient
    // in a photo comes out as bands. Each pass filters every channel along red, then green, then blue with SMOOTH / 16:
    // it removes wobbles one grid step wide and keeps straight lines and parabolas (the look's own curves).
    // tools/make-lr.html does the same sums in the same order, so both write the same bytes.
    static final int SMOOTH_PASSES = 2;
    static final int[] SMOOTH = {-1, 4, 10, 4, -1};

    /** One filter pass along one axis (0 red, 1 green, 2 blue) of a d x d x d RGB table. */
    static double[] smooth(double[] v, int d, int axis) {
        double[] o = new double[v.length];
        int step = axis == 0 ? d * d * 3 : axis == 1 ? d * 3 : 3;
        for (int i = 0; i < d * d * d; i++) {
            int p = axis == 0 ? i / (d * d) : axis == 1 ? i / d % d : i % d;
            for (int c = 0; c < 3; c++) {
                int q = i * 3 + c;
                double s = 0;
                for (int k = -2; k <= 2; k++) s += SMOOTH[k + 2] * at(v, q, p, p + k, step, d);
                o[q] = s / 16;
            }
        }
        return o;
    }

    /** The value at position x of the line through entry q (at position p); past the ends, the straight line
     *  through the two end entries, so the end entries keep their values. */
    static double at(double[] v, int q, int p, int x, int step, int d) {
        if (x < 0) {
            double a = v[q - p * step], b = v[q + (1 - p) * step];
            return a + x * (b - a);
        }
        if (x > d - 1) {
            double a = v[q + (d - 1 - p) * step], b = v[q + (d - 2 - p) * step];
            return a + (x - d + 1) * (a - b);
        }
        return v[q + (x - p) * step];
    }

    // Many colour tables fall off a cliff in the last grid steps toward full blue: red and green drop by up to 7 times
    // as fast as blue rises (Ricoh Positive Film at r22 g24, blue steps 29, 30, 31: red 172, 150, 94 of 255). Light
    // cyans with blue at the top of sRGB (clear skies, white things under a blue cast, blue clipped at 255) sit on that
    // cliff, and their gentle shading comes out as hard blotches of white and deep blue. So in the last FALL_STEPS steps
    // along blue, no channel may fall faster than FALL times the rise of blue: walking up blue, a cell that falls
    // further is lifted to that limit. Cells before those steps never move, so skies and other blues below the cliff
    // keep their colour (pulling both neighbours together instead spread the cliff far down blue and turned skies
    // purple). Rises and the red and green axes are left alone, and so are black-and-white tables (more than a quarter
    // of their entries within GREY of grey), whose fall in the blues is their colour filter.
    // tools/make-lr.html does the same sums in the same order, so both write the same bytes.
    static final double FALL = 1;
    static final int FALL_STEPS = 3;     // blue steps 28-29, 29-30 and 30-31 of a 32-step table
    static final double GREY = 771;      // 3 of 255

    static void limitFall(double[] v, int d) {
        int grey = 0;
        for (int i = 0; i < v.length; i += 3)
            if (Math.max(v[i], Math.max(v[i + 1], v[i + 2])) - Math.min(v[i], Math.min(v[i + 1], v[i + 2])) <= GREY) grey++;
        if (grey * 4 > d * d * d) return;
        double lim = FALL * 65535 / (d - 1);
        for (int line = 0; line < d * d; line++)
            for (int c = 0; c < 3; c++) {
                for (int k = Math.max(0, d - 1 - FALL_STEPS); k < d - 1; k++) {
                    int q = line * d * 3 + c + k * 3;
                    if (v[q + 3] < v[q] - lim) v[q + 3] = v[q] - lim;
                }
            }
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
