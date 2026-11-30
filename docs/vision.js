// AIOR direct vision: SmolVLM-256M-Instruct (real VLM) runs IN-BROWSER via
// transformers.js. The AI genuinely SEES the image — it answers YOUR question
// about it (not a generic caption). Free, no key, ~260MB downloaded once and
// cached forever by the browser. WebGPU when available (desktop), WASM fallback.
(function () {
  var vlm = null, loading = null;
  var TOTAL_MB = "~260MB one-time download";

  function load() {
    if (vlm) return Promise.resolve(vlm);
    if (loading) return loading;
    loading = import("https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1")
      .then(function (T) {
        // task name in transformers.js 3.x for VLMs is "image-to-text"
        return T.pipeline("image-to-text", "HuggingFaceTB/SmolVLM-256M-Instruct", {
          dtype: "q4",
          device: (navigator.gpu ? "webgpu" : "wasm")
        });
      })
      .then(function (p) { vlm = p; return p; })
      .catch(function (e) {
        loading = null; // allow retry
        throw e;
      });
    return loading;
  }

  function ask(dataUrl, question) {
    return load().then(function (p) {
      var q = question || "Describe this image in detail.";
      return p([
        {
          role: "user",
          content: [
            { type: "image", image: dataUrl },
            { type: "text", text: q }
          ]
        }
      ], { max_new_tokens: 256 });
    }).then(function (out) {
      var t = out && out[0] && out[0].generated_text;
      // output can be a string or chat array — normalize
      if (Array.isArray(t)) {
        var m = t[t.length - 1];
        t = (m && m.content) || "";
      }
      return String(t || "").trim();
    });
  }

  window.AIOR_VISION = {
    ask: ask,
    ready: function () { return !!vlm; },
    size: TOTAL_MB
  };
  // legacy hook (caption-only) kept working
  window.AIOR_VISION_DESCRIBE = function (dataUrl) { return ask(dataUrl, null); };
})();
