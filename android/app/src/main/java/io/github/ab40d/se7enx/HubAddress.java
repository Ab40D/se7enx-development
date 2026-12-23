package io.github.ab40d.se7enx;

import android.net.Uri;

/** Which hub addresses the app accepts. Plain HTTP only for private-network hosts. */
final class HubAddress {
    private HubAddress() {}

    static String normalize(String input) {
        String text = input.trim();
        if (text.isEmpty()) return null;
        if (!text.contains("://")) text = "https://" + text;
        Uri u = Uri.parse(text);
        String host = u.getHost();
        if (host == null || u.getUserInfo() != null) return null;
        String scheme = u.getScheme();
        if (!"https".equals(scheme) && !("http".equals(scheme) && isPrivate(host))) return null;
        return scheme + "://" + u.getEncodedAuthority() + "/";
    }

    static boolean isPrivate(String host) {
        if (host.equals("localhost") || host.endsWith(".local")) return true;
        if (!host.matches("\\d{1,3}(\\.\\d{1,3}){3}")) return false;
        String[] p = host.split("\\.");
        int a = Integer.parseInt(p[0]);
        int b = Integer.parseInt(p[1]);
        return a == 10 || a == 127 || (a == 192 && b == 168) || (a == 172 && b >= 16 && b <= 31);
    }

    static boolean sameOrigin(Uri hub, Uri other) {
        return hub.getScheme().equals(other.getScheme()) && hub.getHost().equals(other.getHost()) && port(hub) == port(other);
    }

    private static int port(Uri u) {
        if (u.getPort() != -1) return u.getPort();
        return "https".equals(u.getScheme()) ? 443 : 80;
    }
}
