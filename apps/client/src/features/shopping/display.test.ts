import { quantity } from "./display";

it("keeps the store pack label and scaled amounts readable on a phone", () => {
  expect(quantity(2000, "g")).toBe("2 kg");
  expect(quantity(1500, "ml")).toBe("1,5 L");
  expect(quantity((500 * 7) / 6, "ml")).toBe("583,3 ml");
  expect(quantity(3.5, "piece")).toBe("3½ pièces");
  expect(quantity(null, null)).toBe("Quantité à préciser");
});
