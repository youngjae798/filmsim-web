import java.io.BufferedReader;
import java.io.DataInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.util.Base64;

/**
 * Writes the FilmSim looks (sonyalpha-film/app/assets) as one films.js for the web page,
 * so the page works opened straight from disk.
 * Each look keeps its full 1024-point curve (16-bit little-endian, base64) and its 3x3 matrix x1024.
 *
 * Needs Java 11 or newer, no compiling:
 *   java WebExport.java <assets dir> <out films.js>
 */
public class WebExport {
    public static void main(String[] args) throws IOException {
        if (args.length < 2) {
            System.err.println("usage: java WebExport.java <assets dir> <out films.js>");
            System.exit(2);
        }
        File assets = new File(args[0]);
        StringBuilder js = new StringBuilder("// Made by WebExport from app/assets. Fields: name, brand, kind, curve (base64 u16 x1024), matrix x1024\n");
        js.append("window.FILMS = [\n");
        // brand is "FILM_<brand>" to tell these apart from the Lightroom looks ("LR_<brand>")
        BufferedReader br = new BufferedReader(new InputStreamReader(new FileInputStream(new File(assets, "films.txt")), "UTF-8"));
        String line;
        int n = 0;
        while ((line = br.readLine()) != null) {
            if (line.trim().isEmpty()) continue;
            String[] f = line.split("\\|");
            int[][] lp = load(new File(new File(assets, "films"), f[0]));
            byte[] curve = new byte[2048];
            for (int i = 0; i < 1024; i++) {
                curve[i * 2] = (byte) lp[0][i];
                curve[i * 2 + 1] = (byte) (lp[0][i] >> 8);
            }
            StringBuilder m = new StringBuilder();
            for (int i = 0; i < 9; i++) m.append(i == 0 ? "" : ",").append(lp[1][i]);
            js.append(" {n:").append(str(f[1])).append(",b:").append(str("FILM_" + f[2])).append(",k:").append(str(f.length > 3 ? f[3] : ""))
                    .append(",g:\"").append(Base64.getEncoder().encodeToString(curve)).append("\",m:[").append(m).append("]},\n");
            n++;
        }
        br.close();
        js.append("];\n");
        Writer w = new OutputStreamWriter(new FileOutputStream(args[1]), "UTF-8");
        w.write(js.toString());
        w.close();
        System.out.println(n + " looks written to " + args[1]);
    }

    /** A look file: a 4-byte header, the 1024-point curve (0..1023) and the 3x3 matrix x1024, all big-endian ints. */
    static int[][] load(File f) throws IOException {
        DataInputStream in = new DataInputStream(new FileInputStream(f));
        try {
            in.readInt();
            int[] gamma = new int[1024], m = new int[9];
            for (int i = 0; i < 1024; i++) gamma[i] = in.readInt();
            for (int i = 0; i < 9; i++) m[i] = in.readInt();
            return new int[][] {gamma, m};
        } finally {
            in.close();
        }
    }

    static String str(String s) {
        return "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\"";
    }
}
