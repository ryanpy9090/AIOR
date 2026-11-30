// AIOR in-browser vision: Xenova/vit-gpt2-image-captioning via transformers.js.
// Images attached by the user are captioned locally (free, no key, ~87MB cached
// once in the browser) and the caption + question go to the text AI. This makes
// the AI "see" images 100% free. moondream2 (smarter) would be 824MB — skipped.
(function () {
  var pipe = null, loading = null;

  function load() {
    if (pipe) return Promise.resolve(pipe);
    if (loading) return loading;
    loading = import("https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1").then(function (T) {
      return T.pipeline("image-to-text", "Xenova/vit-gpt2-image-captioning", { dtype: "q8", device: "wasm" });
    }).then(function (p) { pipe = p; return p; });
    return loading;
  }

  // caption one image (data URL or blob URL)
  function caption(dataUrl) {
    return load().then(function (p) { return p(dataUrl); }).then(function (out) {
      var t = out && out[0] && out[0].generated_text ? out[0].generated_text.trim() : "";
      return t;
    });
  }

  // hook into app.js: AIOR_VISION_DESCRIBE(dataUrl) -> Promise<caption>
  window.AIOR_VISION_DESCRIBE = caption;
  window.AIOR_VISION_READY = function () { return !!pipe; };
})();
