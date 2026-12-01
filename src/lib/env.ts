export function getAppUrl() {
  return process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
}

export function getDefaultLocalModelId() {
  return "onnx-community/SmolLM2-135M-Instruct";
}
