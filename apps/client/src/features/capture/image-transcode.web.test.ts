import { ImageManipulator } from "expo-image-manipulator";
import { prepareImageForUpload } from "./image-transcode.web";

jest.mock("expo-image-manipulator", () => ({
  ImageManipulator: { manipulate: jest.fn() },
  SaveFormat: { JPEG: "jpeg" },
}));

it("keeps browser JPEG uploads intact", async () => {
  const input = { uri: "blob:original", filename: "tarte.jpg", mimeType: "image/jpeg" };
  expect(await prepareImageForUpload(input)).toEqual({ ...input, transcoded: false });
  expect(ImageManipulator.manipulate).not.toHaveBeenCalled();
});

it("reports an unavailable HEIC decoder without mislabelling the original", async () => {
  jest.mocked(ImageManipulator.manipulate).mockImplementationOnce(() => {
    throw new Error("Decoder unavailable");
  });
  await expect(
    prepareImageForUpload({
      uri: "data:image/heic;base64,abc",
      mimeType: "image/heic",
      filename: "page.heic",
    }),
  ).rejects.toThrow("Decoder unavailable");
});
