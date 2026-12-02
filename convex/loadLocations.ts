"use node";

import https from "node:https";
import tls from "node:tls";
import { createHash, X509Certificate } from "node:crypto";
import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { titleCase } from "./utils/strings";

// TEMPORARY WORKAROUND, added 2026-12-01. Remove it once scripts.mit.edu has a
// certificate from a CA that is still trusted (see "To remove" below).
//
// The location provider is served from scripts.mit.edu, whose certificate chains
// to eMudhra's "emSign Root CA - G1". Trust stores dropped that root at the end
// of November 2026, after eMudhra's intermediate CA keys were compromised, and
// fetch() in Convex's default runtime has refused the connection since. Node
// lets a request bring its own trust settings, so this action runs in Node.
//
// The request trusts the G1 root: for this request only, and only while the
// server presents the public key pinned below, so nothing else that eMudhra
// signed is accepted. If that connection fails, it tries again with the usual
// roots, as fetch() would. That second path takes over by itself once the
// server has a certificate from a trusted CA, at the cost of a second
// connection on every load.
//
// To remove: once the second path has taken over, every load logs "scripts.mit.edu
// has a trusted certificate again" in the Convex logs. Then delete everything
// down to "End of the temporary workaround" and the "use node" line, and put
// back the handler's plain fetch() from before this was added:
//   git show a6cdd07^:convex/loadLocations.ts
// Afterwards, check in the Convex logs that "load locations" still succeeds.
//
// To check by hand instead, list who issued each certificate the server sends
// (HOST is the host in LOCATION_PROVIDER_URL; the server answers nothing without it):
//   openssl s_client -connect HOST:443 -servername HOST </dev/null 2>/dev/null | grep "i:"
// Today that names InCommon and emSign. The server has moved when issuers are
// listed and none is emSign. No output means the check did not connect.
//
// If this starts failing with "Unexpected public key", do not paste the new key
// in as the pin. The server has kept this key across renewals for years, and
// browsers no longer accept new eMudhra certificates, so a different key on this
// chain is more likely an interception than a renewal. Confirm with SIPB
// (scripts@mit.edu) before changing the pin. The certificate expires 2027-03-05.
const EMSIGN_ROOT_CA_G1 = `-----BEGIN CERTIFICATE-----
MIIDlDCCAnygAwIBAgIKMfXkYgxsWO3W2DANBgkqhkiG9w0BAQsFADBnMQswCQYDVQQGEwJJ
TjETMBEGA1UECxMKZW1TaWduIFBLSTElMCMGA1UEChMcZU11ZGhyYSBUZWNobm9sb2dpZXMg
TGltaXRlZDEcMBoGA1UEAxMTZW1TaWduIFJvb3QgQ0EgLSBHMTAeFw0xODAyMTgxODMwMDBa
Fw00MzAyMTgxODMwMDBaMGcxCzAJBgNVBAYTAklOMRMwEQYDVQQLEwplbVNpZ24gUEtJMSUw
IwYDVQQKExxlTXVkaHJhIFRlY2hub2xvZ2llcyBMaW1pdGVkMRwwGgYDVQQDExNlbVNpZ24g
Um9vdCBDQSAtIEcxMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAk0u76WaK7p1b
1TST0Bsew+eeuGQzf2N4aLTNLnF115sgxk0pvLZoYIr3IZpWNVrzdr3YzZr/k1ZLpVkGoZM0
Kd0WNHVO8oG0x5ZOrRkVUkr+PHB1cM2vK6sVmjM8qrOLqs1D/fXqcP/tzxE7lM5OMhbTI0Aq
d7OvPAEsbO2ZLIvZTmmYsvePQbAyeGHWDV/D+qJAkh1cF+ZwPjXnorfCYuKrpDhMtTk1b+oD
afo6VGiFbdbyL0NVHpENDtjVaqSW0RM8LHhQ6DqS0hdW5TUaQBw+jSztOd9C4INBdN+jzcKG
YEho42kLVACL5HZpIQ15TjQIXhTCzLG3rdd8cIrHhQIDAQABo0IwQDAdBgNVHQ4EFgQU++8N
hp6w492pufEhF38+/PB3KxowDgYDVR0PAQH/BAQDAgEGMA8GA1UdEwEB/wQFMAMBAf8wDQYJ
KoZIhvcNAQELBQADggEBAFn/8oz1h31xPaOfG1vR2vjTnGs2vZupYeveFix0PZ7mddrXuqe8
QhfnPZHr5X3dPpzxz5KsbEjMwiI/aTvFthUvozXGaCocV685743QNcMYDHsAVhzNixl03r4P
EuDQqqE/AjSxcM6dGNYIAwlG7mDgfrbESQRRfXBgvKqy/3lyeqYdPV8q+Mri/Tm3R7nrft8E
I6/6nAYH6ftjk4BAtcZsCjEozgyfz7MjNYBBjWzEN3uBL4ChQEKF6dk4jeihU80Bv2noWgby
RQuQ+q7hv53yrlc8pa6yVvSLZUDp/TGBLPQ5Cdjua6e0ph0VpZj3AYHYhX3zUVxxiN66zB+A
fko=
-----END CERTIFICATE-----`;

// SHA-256 of the public key that the scripts.mit.edu servers present.
const SCRIPTS_PUBLIC_KEY_SHA256 = "FUph5M5t9zNfX2GmNru9Hf2aTNoCobGE7mGk7Hx1SwY=";

// Node's own roots minus eMudhra's, so the pinned request is the only way in for them.
const usualRoots = () =>
  tls.rootCertificates.filter((pem) => !new X509Certificate(pem).subject.includes("emSign"));

const pinnedToScripts: https.RequestOptions = {
  ca: EMSIGN_ROOT_CA_G1,
  checkServerIdentity: (host, cert) => {
    const wrongHost = tls.checkServerIdentity(host, cert);
    if (wrongHost) return wrongHost;

    const publicKey = createHash("sha256").update(cert.pubkey ?? "").digest("base64");
    if (publicKey !== SCRIPTS_PUBLIC_KEY_SHA256)
      return new Error(`Unexpected public key for ${host}: ${publicKey}`);
  },
};

// Rejects only when the connection fails. An HTTP error still resolves, with its status.
const get = (url: string, options: https.RequestOptions) =>
  new Promise<{ status?: number; body: string }>((resolve, reject) => {
    // rejectUnauthorized is spelled out so that no environment variable can switch the checks off.
    const settings = { agent: false, timeout: 10_000, ...options, rejectUnauthorized: true };

    const request = https.get(url, settings, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => (body += chunk));
      response.on("end", () => resolve({ status: response.statusCode, body }));
      response.on("error", reject);
    });

    request.on("timeout", () => request.destroy(new Error("Timed out fetching location data.")));
    request.on("error", reject);
  });

const getFromScripts = async (url: string, headers: Record<string, string>) => {
  try {
    return await get(url, { headers, ...pinnedToScripts });
  } catch (pinnedError) {
    try {
      const response = await get(url, { headers, ca: usualRoots() });
      console.warn(
        "scripts.mit.edu has a trusted certificate again: remove the workaround in convex/loadLocations.ts."
      );
      return response;
    } catch (usualError) {
      // Which of the two matters depends on which certificate the server has, so report both.
      const [pinned, usual] = [pinnedError, usualError].map((error) => (error as Error).message);
      throw new Error(`${pinned} (pinned request); ${usual} (usual roots)`);
    }
  }
};
// End of the temporary workaround.

export const loadLocations = internalAction({
  args: {},
  handler: async (ctx) => {
    if (!process.env.LOCATION_PROVIDER_URL || !process.env.LOCATION_PROVIDER_USERNAME_PASSWORD)
      throw new Error("LOCATION_PROVIDER_URL or LOCATION_PROVIDER_USERNAME_PASSWORD not set.");

    // Fetch location data from the location provider.
    const response = await getFromScripts(process.env.LOCATION_PROVIDER_URL, {
      // LOCATION_PROVIDER_USERNAME_PASSWORD = username:password (eg. "wokenet:abcd1234")
      Authorization: `Basic ${btoa(process.env.LOCATION_PROVIDER_USERNAME_PASSWORD)}`,
    });

    if (response.status !== 200) throw new Error("Failed to fetch location data.");
    const data = JSON.parse(response.body) as {
      members: Array<{
        id: string;
        firstName: string;
        lastName: string | null;
        features: {
          shareLocation: "1" | "0";
          disconnected: "1" | "0";
          shareOffTimestamp: string | null;
        };
        location: {
          latitude: string;
          longitude: string;
          timestamp: string;
          accuracy: string;
          battery: string;
        } | null;
      }>;
    };

    // Map raw member data to our locations format.
    const locations = data.members
      .filter(
        (member) =>
          member.location &&
          member.features.shareLocation === "1" &&
          member.features.disconnected === "0"
      )
      .map(({ location, id, firstName, lastName }) => {
        // Split off just the first word in case people
        // enter their full name in the first name field.
        const [first, ...rest] = firstName.trim().split(/\s+/);
        // Prefer the actual last name field, but fall back to the
        // remainder of the first name field if it holds a full name.
        const last = (lastName?.trim() || rest.join(" ")).trim();

        return {
          providerId: id,
          name: titleCase(first).trim(),
          lastName: last ? titleCase(last) : undefined,
          latitude: Number(location!.latitude),
          longitude: Number(location!.longitude),
          timestamp: Number(location!.timestamp) * 1000, // convert to ms
          accuracy: Number(location!.accuracy),
        };
      });

    await ctx.runMutation(internal.locations.setLocations, {
      locations,
      // Everyone in the Life360 circle, sharing or not: whoever is missing from it has left.
      memberIds: data.members.map((member) => member.id),
    });
  },
});
