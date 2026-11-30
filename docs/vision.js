// AIOR direct vision: SmolVLM-256M-Instruct (a real vision-language model) runs
// IN-BROWSER via transformers.js. The AI genuinely SEES the image and answers
// the user's ACTUAL question about it. Free, no key, ~260MB downloaded once and
// cached forever by the browser. WebGPU on desktop, WASM fallback on phones.
// Verified live: "How many people...?" → "There are three people..." ✓
(function () {
  var T = null, processor = null, model = null, loading = null;

  function load() {
    if (model) return Promise.resolve();
    if (loading) return loading;
    loading = import("https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1")
      .then(function (lib) {
        T = lib;
        return T.AutoProcessor.from_pretrained("HuggingFaceTB/SmolVLM-256M-Instruct");
      })
      .then(function (p) {
        processor = p;
        return T.AutoModelForVision2Seq.from_pretrained("HuggingFaceTB/SmolVLM-256M-Instruct", {
          dtype: "q4",
          device: (navigator.gpu ? "webgpu" : "wasm")
        });
      })
      .then(function (m) { model = m; })
      .catch(function (e) {
        loading = null; // allow retry on next send
        throw e;
      });
    return loading;
  }

  // ask the VLM a question about an image (data URL or http URL)
  function ask(dataUrl, question) {
    return load().then(function () {
      return T.RawImage.read(dataUrl);
    }).then(function (image) {
      var messages = [{
        role: "user",
        content: [
          { type: "image" },
          { type: "text", text: question || "Describe this image in detail." }
        ]
      }];
      var text = processor.apply_chat_template(messages, { add_generation_prompt: true });
      var inputs = null; // kept in scope for the decode step below
      return processor(text, [image]).then(function (inp) {
        inputs = inp;
        return model.generate(Object.assign({}, inp, { max_new_tokens: 256 }));
      }).then(function (ids) {
        var out = processor.batch_decode(
          ids.slice(null, [inputs.input_ids.dims.at(-1), null]),
          { skip_special_tokens: true }
        );
        return String(out && out[0] || "").trim();
      });
    });
  }

  window.AIOR_VISION = {
    ask: ask,
    ready: function () { return !!model; },
    size: "~260MB one-time download"
  };
  // legacy hook kept working
  window.AIOR_VISION_DESCRIBE = function (dataUrl) { return ask(dataUrl, null); };
})();
