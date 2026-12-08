import assert from "node:assert/strict";
import test from "node:test";
import { kieToGptImage, kieToPiapiTask, piapiResultUrls, piapiState } from "./client";

test("imagem usa GPT Image 1.5 por padrão, com tamanho pela proporção", () => {
  const edit = kieToGptImage("gpt-image-2-image-to-image", {
    prompt: "p",
    input_urls: ["https://a/1.png", "https://a/2.png"],
    aspect_ratio: "9:16",
    resolution: "2K",
  });
  assert.equal(edit.model, "gpt-image-1.5");
  assert.equal(edit.size, "1024x1536");
  assert.equal(edit.quality, "high");
  assert.deepEqual(edit.refs, ["https://a/1.png", "https://a/2.png"]);

  const logo = kieToGptImage("gpt-image-2-text-to-image", {
    prompt: "p",
    aspect_ratio: "auto",
    resolution: "1K",
    background: "transparent",
  });
  assert.equal(logo.size, "1024x1024");
  assert.equal(logo.quality, "medium");
  assert.equal(logo.transparent, true);
  assert.deepEqual(logo.refs, []);
});

test("imagem com referência vira nano-banana com image_urls", () => {
  const body = kieToPiapiTask("gpt-image-2-image-to-image", {
    prompt: "p",
    input_urls: ["https://a/1.png", "https://a/2.png"],
    aspect_ratio: "auto",
    resolution: "2K",
  });
  assert.equal(body.model, "gemini");
  assert.deepEqual(body.input.image_urls, ["https://a/1.png", "https://a/2.png"]);
  assert.equal(body.input.resolution, "2K");
  assert.equal(body.input.aspect_ratio, undefined);
});

test("grok vira seedance-2-fast usando só o quadro aprovado", () => {
  const body = kieToPiapiTask("grok-imagine-video-1-5-preview", {
    prompt: "p",
    image_urls: ["https://a/frame.png"],
    aspect_ratio: "9:16",
    resolution: "1080p",
    duration: 20,
  });
  assert.equal(body.model, "seedance");
  assert.equal(body.task_type, "seedance-2-fast");
  assert.equal(body.input.mode, "first_last_frames");
  assert.deepEqual(body.input.image_urls, ["https://a/frame.png"]);
  assert.equal(body.input.resolution, "720p");
  assert.equal(body.input.duration, 15);
});

test("seedance 2 mantém o first frame e aceita 1080p", () => {
  const body = kieToPiapiTask("bytedance/seedance-2", {
    prompt: "p",
    first_frame_url: "https://a/f.png",
    reference_image_urls: ["https://a/f.png", "https://a/x.png"],
    aspect_ratio: "9:16",
    resolution: "1080p",
    duration: 8,
  });
  assert.equal(body.task_type, "seedance-2");
  assert.deepEqual(body.input.image_urls, ["https://a/f.png"]);
  assert.equal(body.input.resolution, "1080p");
});

test("status e URLs de saída", () => {
  assert.equal(piapiState("Completed"), "success");
  assert.equal(piapiState("failed"), "fail");
  assert.equal(piapiState("processing"), "generating");
  assert.equal(piapiState(""), "waiting");
  assert.deepEqual(piapiResultUrls({ video: "https://v/1.mp4" }), ["https://v/1.mp4"]);
  assert.deepEqual(piapiResultUrls({ image_url: "https://i/1.png", image_urls: ["https://i/1.png"] }), ["https://i/1.png"]);
});
