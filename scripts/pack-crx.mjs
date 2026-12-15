import archiver from "archiver";
import { createPrivateKey, createPublicKey, createSign, createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");

const distDir = join(root, process.argv[2] ?? "dist");
const keyPath = join(root, process.argv[3] ?? ".private/signing-key.pem");
const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
const outputPath = join(root, process.argv[4] ?? join("release", `social-telegram-embedder-v${manifest.version}.crx`));

if (!existsSync(keyPath)) {
    console.error(`Signing key not found at ${keyPath}. Generate one with scripts/pack-crx.mjs prerequisites (see README) or pass its path as the second argument.`);
    process.exit(1);
}

/**
 * Encodes a protobuf varint.
 *
 * @param value - Non-negative integer to encode.
 * @returns Varint bytes.
 */
function encodeVarint(value) {
    const bytes = [];

    do {
        let byte = value % 128;
        value = Math.floor(value / 128);

        if (value > 0) {
            byte |= 0x80;
        }

        bytes.push(byte);
    } while (value > 0);

    return Buffer.from(bytes);
}

/**
 * Encodes a length-delimited protobuf field.
 *
 * @param fieldNumber - Protobuf field number.
 * @param payload - Field bytes.
 * @returns Encoded field bytes.
 */
function encodeLengthDelimited(fieldNumber, payload) {
    return Buffer.concat([
        encodeVarint((fieldNumber << 3) | 2),
        encodeVarint(payload.length),
        payload
    ]);
}

/**
 * Zips the built extension into memory.
 *
 * @returns Zip archive bytes.
 */
async function zipDist() {
    const chunks = [];

    await new Promise((resolve, reject) => {
        const archive = archiver("zip", { zlib: { level: 9 } });

        archive.on("data", (chunk) => chunks.push(chunk));
        archive.on("error", reject);
        archive.on("end", resolve);
        archive.directory(distDir, false);
        archive.finalize();
    });

    return Buffer.concat(chunks);
}

const privateKey = createPrivateKey(readFileSync(keyPath));
const publicKeyDer = createPublicKey(privateKey).export({ type: "spki", format: "der" });
const crxId = createHash("sha256").update(publicKeyDer).digest().subarray(0, 16);
const signedData = encodeLengthDelimited(1, crxId);
const signingInput = Buffer.concat([
    Buffer.from("CRX3 SignedData\0", "utf8"),
    (() => {
        const length = Buffer.alloc(4);
        length.writeUInt32LE(signedData.length, 0);
        return length;
    })(),
    signedData
]);
const signer = createSign("RSA-SHA256");
signer.update(signingInput);
const signature = signer.sign(privateKey);
const proof = Buffer.concat([
    encodeLengthDelimited(1, publicKeyDer),
    encodeLengthDelimited(2, signature)
]);
const header = Buffer.concat([
    encodeLengthDelimited(2, proof),
    encodeLengthDelimited(3, signedData)
]);
const zipBytes = await zipDist();
const crxHeader = Buffer.alloc(12);
crxHeader.write("Cr24", 0, "utf8");
crxHeader.writeUInt32LE(3, 4);
crxHeader.writeUInt32LE(header.length, 8);
const crx = Buffer.concat([crxHeader, header, zipBytes]);

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, crx);
console.log("Created", outputPath);
