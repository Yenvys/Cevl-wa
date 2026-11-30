import * as cheerio from "cheerio";
import axios from "axios";

const ENGINE_CONFIG = Object.freeze({
  TARGET_HOST: "bmV3cy5nb29nbGUuY29t",
  DEFAULT_LANG: "id",
  DEFAULT_REGION: "ID",
  NETWORK_TIMEOUT: 12000,
  UA_POOL:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
});

class GoogleScraperKernel {
  constructor() {
    this.resolverHost = Buffer.from(ENGINE_CONFIG.TARGET_HOST, "base64").toString("utf-8");
  }

  $extractCipherPayload(sourceUrl) {
    if (!sourceUrl || typeof sourceUrl !== "string") return null;
    const pointer = sourceUrl.indexOf("articles/");
    if (pointer === -1) return null;
    return sourceUrl.substring(pointer + 9).split("?")[0];
  }

  $transformSerialization(cipherText) {
    let serialized = cipherText.replace(/-/g, "+").replace(/_/g, "/");
    const padMetric = serialized.length % 4;
    if (padMetric > 0) {
      serialized += "=".repeat(4 - padMetric);
    }
    return serialized;
  }

  compileBinaryPayload(rawUrl) {
    try {
      const token = this.$extractCipherPayload(rawUrl);
      if (!token) return rawUrl;

      const targetMatrix = this.$transformSerialization(token);
      const byteBuffer = Buffer.from(targetMatrix, "base64");
      const streamOutput = byteBuffer.toString("utf-8");

      const urlVector = streamOutput.match(/https?:\/\/[^\s"><]+/g);
      return urlVector && urlVector.length > 0 ? urlVector[0] : rawUrl;
    } catch {
      return rawUrl;
    }
  }

  async executeQueryPipeline(searchToken) {
    if (!searchToken || searchToken.trim().length === 0) {
      return { status: false, error: "Query tidak boleh kosong" };
    }

    const queryHex = encodeURIComponent(searchToken);
    const endpointUri = `https://${this.resolverHost}/rss/search?q=${queryHex}&hl=${ENGINE_CONFIG.DEFAULT_LANG}&gl=${ENGINE_CONFIG.DEFAULT_REGION}&ceid=${ENGINE_CONFIG.DEFAULT_REGION}:${ENGINE_CONFIG.DEFAULT_LANG}`;

    try {
      const networkResponse = await axios.get(endpointUri, {
        timeout: ENGINE_CONFIG.NETWORK_TIMEOUT,
        headers: {
          "User-Agent": ENGINE_CONFIG.UA_POOL,
        },
      });

      if (networkResponse.status !== 200) {
        throw new Error(`Google rejected stream with status: ${networkResponse.status}`);
      }

      const documentContext = cheerio.load(networkResponse.data, { xmlMode: true });
      const allocationPool = [];

      documentContext("item").each((index, structuralNode) => {
        const nodeLink = documentContext(structuralNode).find("link").text();
        const processedAddress = this.compileBinaryPayload(nodeLink);

        allocationPool.push({
          index_node: index + 1,
          resource_title: documentContext(structuralNode).find("title").text(),
          resolved_endpoint: processedAddress,
          temporal_stamp: documentContext(structuralNode).find("pubDate").text(),
          origin_node: documentContext(structuralNode).find("source").text(),
        });
      });

      return { status: true, results: allocationPool };
    } catch (pipelineError) {
      return { status: false, error: pipelineError.message };
    }
  }
}

export async function GoogleSearch(query) {
  const kernel = new GoogleScraperKernel();
  return kernel.executeQueryPipeline(query);
}

export default GoogleSearch;
