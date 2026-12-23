package io.github.torgh.tripdeck;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.Log;
import androidx.core.content.IntentCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * "Share → TripDeck" from Gmail, Maps, the gallery…: a ticket, a picture or a place's text and link. The
 * files are copied to the app's cache, as the right to read them ends with the share.
 */
@CapacitorPlugin(name = "ShareTarget")
public class ShareTargetPlugin extends Plugin {
    private static final String FOLDER = "shared-in";
    private static final int MAX_FILES = 10;
    /** As MAX_FILE_BYTES in mobile/src/attachments.ts. */
    private static final long MAX_BYTES = 25L * 1024 * 1024;

    private Intent waiting;

    @Override
    public void load() {
        keep(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (keep(intent)) notifyListeners("shared", new JSObject());
    }

    private synchronized boolean keep(Intent intent) {
        if (intent == null) return false;
        String action = intent.getAction();
        if (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) return false;
        // Opened again from the recent apps: Android repeats a share that was dealt with long ago.
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return false;
        waiting = new Intent(intent);
        // Nor when the activity is made anew.
        intent.setAction(Intent.ACTION_MAIN);
        return true;
    }

    private synchronized Intent next() {
        Intent intent = waiting;
        waiting = null;
        return intent;
    }

    /** What was shared, once: `text`, `title` and `files` ({path, name, type}); `skipped` could not be read. */
    @PluginMethod
    public void take(PluginCall call) {
        Intent intent = next();
        JSObject result = new JSObject();
        if (intent == null) {
            call.resolve(result);
            return;
        }
        CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        CharSequence title = intent.getCharSequenceExtra(Intent.EXTRA_SUBJECT);
        if (text != null) result.put("text", text.toString());
        if (title != null) result.put("title", title.toString());

        File folder = new File(getContext().getCacheDir(), FOLDER);
        clear(folder);
        JSArray files = new JSArray();
        int skipped = 0;
        for (Uri uri : urisOf(intent)) {
            try {
                if (files.length() >= MAX_FILES) throw new IOException("Too many files");
                files.put(copy(uri, new File(folder, String.valueOf(files.length()))));
            } catch (IOException | RuntimeException e) {
                Log.w("ShareTarget", "Could not read a shared file", e);
                skipped++;
            }
        }
        result.put("files", files);
        result.put("skipped", skipped);
        call.resolve(result);
    }

    private static List<Uri> urisOf(Intent intent) {
        List<Uri> uris = new ArrayList<>();
        if (Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())) {
            List<Uri> many = IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri.class);
            if (many != null) uris.addAll(many);
        } else {
            Uri one = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri.class);
            if (one != null) uris.add(one);
        }
        ClipData clip = intent.getClipData();
        if (uris.isEmpty() && clip != null) {
            for (int i = 0; i < clip.getItemCount(); i++) {
                if (clip.getItemAt(i).getUri() != null) uris.add(clip.getItemAt(i).getUri());
            }
        }
        return uris;
    }

    private JSObject copy(Uri uri, File target) throws IOException {
        // Any app can start this. Only another app's shared content is read, never a path or a provider of
        // our own, which would let it have TripDeck open its own private files.
        String authority = uri.getAuthority();
        if (!ContentResolver.SCHEME_CONTENT.equals(uri.getScheme()) || authority == null) throw new IOException("Not shared content");
        String host = authority.substring(authority.lastIndexOf('@') + 1);
        if (host.startsWith(getContext().getPackageName())) throw new IOException("Not another app's content");

        ContentResolver resolver = getContext().getContentResolver();
        try (InputStream in = resolver.openInputStream(uri); OutputStream out = new FileOutputStream(target)) {
            if (in == null) throw new IOException("Nothing to read");
            byte[] buffer = new byte[64 * 1024];
            long total = 0;
            for (int n; (n = in.read(buffer)) > 0; ) {
                total += n;
                if (total > MAX_BYTES) throw new IOException("Too big");
                out.write(buffer, 0, n);
            }
        }
        JSObject file = new JSObject();
        file.put("path", Uri.fromFile(target).toString());
        file.put("name", nameOf(resolver, uri));
        file.put("type", resolver.getType(uri));
        return file;
    }

    private static String nameOf(ContentResolver resolver, Uri uri) {
        try (Cursor cursor = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst() && !cursor.isNull(0)) return cursor.getString(0);
        } catch (RuntimeException e) {
            Log.w("ShareTarget", "No name for a shared file", e);
        }
        return "";
    }

    /** What the last share left; by now it is a voucher or was turned down. */
    private static void clear(File folder) {
        File[] old = folder.listFiles();
        if (old != null) for (File file : old) file.delete();
        folder.mkdirs();
    }
}
