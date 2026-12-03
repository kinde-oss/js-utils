/**
 * Creates a random string, with a non-cryptographic fallback for compatibility.
 * Do not use this helper for security-sensitive values.
 * @throws {RangeError} If length is negative or not an integer.
 */
export const generateRandomString = (length: number = 28): string => {
  validateLength(length);
  const crypto = globalThis.crypto;
  if (typeof crypto?.getRandomValues === "function") {
    return randomHex(crypto, length);
  }
  return generateRandomStringNonCrypto(length);
};

/**
 * Returns a cryptographically random lowercase hex string of the requested length.
 * @throws {RangeError} If length is negative or not an integer.
 * @throws {Error} If crypto.getRandomValues is unavailable.
 */
export const generateSecureRandomString = (length: number): string => {
  validateLength(length);
  const crypto = globalThis.crypto;
  if (typeof crypto?.getRandomValues !== "function") {
    throw new Error("Secure randomness requires crypto.getRandomValues.");
  }
  return randomHex(crypto, length);
};

function validateLength(length: number): void {
  if (!Number.isInteger(length) || length < 0) {
    throw new RangeError(
      "Random string length must be a non-negative integer.",
    );
  }
}

function randomHex(crypto: Crypto, length: number): string {
  const arr = new Uint8Array(Math.ceil(length / 2));
  crypto.getRandomValues(arr);
  return Array.from(arr, dec2hex).join("").slice(0, length);
}

function dec2hex(dec: number) {
  return dec.toString(16).padStart(2, "0");
}

function generateRandomStringNonCrypto(length: number = 28) {
  const characters =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let result = "";
  const charactersLength = characters.length;

  for (let i = 0; i < length; i++) {
    result += characters.charAt(Math.floor(Math.random() * charactersLength));
  }

  return result;
}
