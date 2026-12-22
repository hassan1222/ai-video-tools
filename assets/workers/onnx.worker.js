// Runs one ONNX model off the main thread. The runtime is loaded from a pinned CDN version.
// {type:'load', id, model, external?:[{path,data}], ep?:'webgpu', dims?:{name:size}} -> {type:'loaded', id, inputs, outputs}
// {type:'run', id, feeds:{name:{data,dims}}} -> {type:'result', id, outputs:{name:{data,dims}}}
const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist';
let ort = null, session = null;

async function load({ model, external, ep = 'wasm', dims }) {
  ort ??= await import(`${ORT}/${ep === 'webgpu' ? 'ort.webgpu.min.mjs' : 'ort.wasm.min.mjs'}`);
  ort.env.wasm.numThreads = 1; ort.env.logLevel = 'error'; ort.env.wasm.wasmPaths = `${ORT}/`;
  session = await ort.InferenceSession.create(new Uint8Array(model), {
    executionProviders: [ep], logSeverityLevel: 3, graphOptimizationLevel: 'all', ...(dims && { freeDimensionOverrides: dims }),
    externalData: external?.map((e) => ({ path: e.path, data: new Uint8Array(e.data) })),
  });
  return { inputs: session.inputNames, outputs: session.outputNames };
}

async function run({ feeds }) {
  const f = {}; for (const [k, v] of Object.entries(feeds)) f[k] = new ort.Tensor(v.type || 'float32', v.data, v.dims);
  const res = await session.run(f), outputs = {}, transfer = [];
  for (const k of Object.keys(res)) { const d = res[k].data; outputs[k] = { data: d, dims: res[k].dims }; transfer.push(d.buffer); }
  return { outputs, transfer };
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'load') self.postMessage({ type: 'loaded', id: data.id, ...(await load(data)) });
    else if (data.type === 'run') { const { outputs, transfer } = await run(data); self.postMessage({ type: 'result', id: data.id, outputs }, transfer); }
  } catch (e) { self.postMessage({ type: 'error', id: data.id, message: String(e?.message || e) }); }
};
