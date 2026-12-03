import {
  generateRandomString,
  generateSecureRandomString,
} from "./generateRandomString";
import { describe, it, expect } from "vitest";

describe("generateRandomString", () => {
  it.each([1, 10, 15])("returns exactly %i characters", (length) => {
    expect(generateRandomString(length)).toHaveLength(length);
  });

  it.each([-1, -2, 2.5, NaN, Infinity])(
    "rejects invalid length %s",
    (length) => {
      expect(() => generateRandomString(length)).toThrow(RangeError);
    },
  );

  it("should generate a string containing only valid characters", () => {
    const length = 20;
    const result = generateRandomString(length);
    const validCharacters =
      "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    for (const char of result) {
      expect(validCharacters).toContain(char);
    }
  });

  it("should generate different strings on subsequent calls", () => {
    const length = 15;
    const result1 = generateRandomString(length);
    const result2 = generateRandomString(length);
    expect(result1).not.toBe(result2);
  });

  it("should handle a length of 0", () => {
    const length = 0;
    const result = generateRandomString(length);
    expect(result).toHaveLength(0);
  });

  it("should handle a large length", () => {
    const length = 1000;
    const result = generateRandomString(length);
    expect(result).toHaveLength(length);
  });
});

describe("generateSecureRandomString", () => {
  it.each([0, 1, 15, 16, 32, 52])(
    "returns exactly %i hex characters",
    (length) => {
      const result = generateSecureRandomString(length);
      expect(result).toHaveLength(length);
      expect(result).toMatch(/^[0-9a-f]*$/);
    },
  );

  it.each([-1, -2, 2.5, NaN, Infinity])(
    "rejects invalid length %s",
    (length) => {
      expect(() => generateSecureRandomString(length)).toThrow(RangeError);
    },
  );
});
