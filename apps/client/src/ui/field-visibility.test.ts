import { revealOffset } from "./field-visibility";

const frame = { top: 100, bottom: 400 };
it("only scrolls the clipped edge above the action bar or below the header", () => {
  expect(revealOffset(frame, { top: 120, bottom: 300 })).toBe(0);
  expect(revealOffset(frame, { top: 65, bottom: 125 })).toBe(-45);
  expect(revealOffset(frame, { top: 360, bottom: 430 })).toBe(40);
});
it("does not alternate between edges for an oversized multiline field", () => {
  expect(revealOffset(frame, { top: 90, bottom: 500 })).toBe(0);
});
