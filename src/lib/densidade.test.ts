import { describe, it, expect, beforeEach } from "vitest";
import { aplicarDensidade, lerDensidade } from "./densidade";

describe("densidade da interface", () => {
  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.density;
  });

  it("grava e reaplica a densidade compacta", () => {
    aplicarDensidade("compact");
    expect(document.documentElement.dataset.density).toBe("compact");
    expect(lerDensidade()).toBe("compact");
  });
});
