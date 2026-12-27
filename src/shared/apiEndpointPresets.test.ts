import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyOpenAiCompatAuthHeaders,
  CHAT_API_PROVIDER_PRESETS,
  openAiCompatModelsUrl,
  resolveChatProviderPresetIdFromBaseUrl,
} from "./apiEndpointPresets.ts";

function headersFor(baseUrl: string, apiKey = "test-key") {
  const headers: Record<string, string> = {};
  applyOpenAiCompatAuthHeaders(headers, baseUrl, apiKey);
  return headers;
}

test("TrustedRouter：由接口地址反推服务商，并带上 X-Title", () => {
  const baseUrl = "https://api.trustedrouter.com/v1";
  for (const url of [baseUrl, `${baseUrl}/`]) {
    assert.equal(resolveChatProviderPresetIdFromBaseUrl(url), "trustedrouter");
    assert.equal(openAiCompatModelsUrl(url), `${baseUrl}/models`);
    assert.deepEqual(headersFor(url), {
      Authorization: "Bearer test-key",
      "X-Title": "ColorTxt",
    });
  }
  assert.deepEqual(headersFor(baseUrl, "  "), {});
});

test("X-Title 不发给其他服务商", () => {
  for (const preset of CHAT_API_PROVIDER_PRESETS) {
    if (preset.id === "trustedrouter") continue;
    assert.equal("X-Title" in headersFor(preset.baseUrl), false, preset.id);
  }
  assert.equal(
    "X-Title" in headersFor("https://api.trustedrouter.com.example.org/v1"),
    false,
  );
});
