import { describe, it, expect } from "vitest";
import Ajv2020 from "ajv/dist/2020.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("ATF v0.1 schema", () => {
  it("accepts every example event in the spec", () => {
    const schema = JSON.parse(readFileSync(join(root, "schema/atf-0.1.schema.json"), "utf8"));
    const validate = new Ajv2020({ strict: false, allErrors: true, validateFormats: false }).compile(schema);
    const spec = readFileSync(join(root, "docs/atf-v0.1.md"), "utf8");
    const lines = spec.split("\n").filter((l) => l.startsWith('{"atf_version"'));
    expect(lines.length).toBeGreaterThan(10);
    for (const line of lines) {
      const event = JSON.parse(line);
      expect(validate(event), JSON.stringify(validate.errors)).toBe(true);
    }
  });

  it("rejects an event without the required envelope", () => {
    const schema = JSON.parse(readFileSync(join(root, "schema/atf-0.1.schema.json"), "utf8"));
    const validate = new Ajv2020({ strict: false, allErrors: true, validateFormats: false }).compile(schema);
    expect(validate({ atf_version: "0.1", type: "message", role: "user", content: [] })).toBe(false);
  });
});
