
import { GoogleGenAI } from "@google/genai";

const getGeminiClient = () => {
  const apiKey = process.env.API_KEY;
  if (!apiKey) {
    console.warn("API_KEY not found in environment.");
    return null;
  }
  return new GoogleGenAI({ apiKey });
};

/**
 * Analyzes an audio/video buffer using Gemini 3 Flash.
 * We convert the raw buffer to a base64 string.
 */
export const analyzeAudioContent = async (mediaBlob: Blob): Promise<string> => {
  const ai = getGeminiClient();
  if (!ai) return "错误: 未检测到 API Key。请检查配置。";

  try {
    // Convert Blob to Base64
    const reader = new FileReader();
    const base64Promise = new Promise<string>((resolve, reject) => {
      reader.onloadend = () => {
        const result = reader.result as string;
        // Remove data URL prefix (e.g., "data:audio/wav;base64," or "data:video/mp4;base64,")
        const base64Data = result.split(',')[1];
        resolve(base64Data);
      };
      reader.onerror = reject;
    });
    reader.readAsDataURL(mediaBlob);
    const base64Data = await base64Promise;

    const prompt = `
      你是一位专业的声学工程师。
      请分析这段媒体文件（如果是视频，请着重分析其音轨）。
      1. 识别声音的可能来源（例如：机械噪音、人声、乐器、环境音等）。
      2. 描述其频率特征（低频隆隆声、高频尖啸、宽带噪声等）。
      3. 指出任何明显的瞬态事件或声音模式。
      4. 如果包含语音，请简要概括说话内容。
      请使用中文回答，保持专业且简洁。
    `;

    // Updated to use the recommended gemini-3-flash-preview model
    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: mediaBlob.type || 'audio/wav',
              data: base64Data
            }
          },
          { text: prompt }
        ]
      }
    });

    return response.text || "未能生成分析结果。";

  } catch (error) {
    console.error("Gemini Analysis Failed:", error);
    return "分析失败，可能文件过大或格式不支持，请重试。";
  }
};
