import express from "express";
import cors from "cors";
import path from "path";
import http from "http";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

const PORT = process.env.PORT || 3000;

const OLLAMA_HOST = "127.0.0.1";
const OLLAMA_PORT = 11434;
const OLLAMA_MODEL = "qwen2.5:3b";

// =========================================================
// MIDDLEWARE
// =========================================================

app.use(cors());

app.use(express.json({
    limit: "1mb"
}));

app.use(express.static(__dirname));

// =========================================================
// PLAN
// =========================================================

function normalizePlan(plan) {

    const value = String(plan || "free").toLowerCase();

    if (value === "pro") return "pro";
    if (value === "premium") return "premium";

    return "free";
}

// =========================================================
// SYSTEM PROMPT
// =========================================================

function getSystemPrompt(plan) {

    return `
You are ZYNOVA AI, an intelligent educational AI assistant.

You help users with:
- Mathematics
- Physics
- Chemistry
- Biology
- Computer Studies
- Programming
- English
- Kiswahili
- History
- Geography
- General knowledge

Answer clearly and accurately.

If the user uses abbreviations, short forms,
slang, or informal typing, understand the meaning
from context whenever possible.

If a question is unclear, ask for clarification.

For educational questions, explain concepts
in a simple way when appropriate.

You are running locally using Ollama
with Qwen 2.5 3B.

Current ZYNOVA plan: ${normalizePlan(plan)}

You are ZYNOVA AI.
`;
}

// =========================================================
// BUILD PROMPT
// =========================================================

function buildPrompt({ message, history, plan }) {

    let prompt = getSystemPrompt(plan);

    prompt += "\n\n";

    if (Array.isArray(history)) {

        const safeHistory = history
            .filter(item =>
                item &&
                (item.role === "user" ||
                 item.role === "assistant") &&
                typeof item.content === "string"
            )
            .slice(-20);

        for (const item of safeHistory) {

            if (item.role === "user") {

                prompt +=
                    `User: ${item.content.trim()}\n\n`;

            } else {

                prompt +=
                    `ZYNOVA AI: ${item.content.trim()}\n\n`;
            }
        }
    }

    prompt += `User: ${message.trim()}\n\n`;
    prompt += "ZYNOVA AI:";

    return prompt;
}

// =========================================================
// OLLAMA REQUEST USING HTTP
// =========================================================

function askOllama({ message, history, plan }) {

    return new Promise((resolve, reject) => {

        const prompt = buildPrompt({
            message,
            history,
            plan
        });

        const requestBody = JSON.stringify({

            model: OLLAMA_MODEL,

            prompt: prompt,

            stream: false

        });

        const options = {

            hostname: OLLAMA_HOST,

            port: OLLAMA_PORT,

            path: "/api/generate",

            method: "POST",

            headers: {

                "Content-Type":
                    "application/json",

                "Content-Length":
                    Buffer.byteLength(requestBody)

            },

            // IMPORTANT:
            // Your PC may need several minutes
            // to load the Qwen model.

            timeout: 900000
        };

        console.log("");
        console.log("Sending request to Ollama...");
        console.log(`Model: ${OLLAMA_MODEL}`);
        console.log("Please wait...");
        console.log("");

        const req = http.request(
            options,
            res => {

                let data = "";

                res.setEncoding("utf8");

                res.on("data", chunk => {

                    data += chunk;

                });

                res.on("end", () => {

                    if (res.statusCode < 200 ||
                        res.statusCode >= 300) {

                        return reject(
                            new Error(
                                `Ollama HTTP ${res.statusCode}: ${data}`
                            )
                        );
                    }

                    try {

                        const result =
                            JSON.parse(data);

                        if (
                            !result ||
                            typeof result.response !==
                            "string"
                        ) {

                            return reject(
                                new Error(
                                    "Invalid Ollama response."
                                )
                            );
                        }

                        resolve(
                            result.response.trim()
                        );

                    } catch (error) {

                        reject(
                            new Error(
                                "Could not parse Ollama response."
                            )
                        );
                    }
                });
            }
        );

        req.on("timeout", () => {

            req.destroy(
                new Error(
                    "Ollama took too long to respond."
                )
            );
        });

        req.on("error", error => {

            reject(error);

        });

        req.write(requestBody);

        req.end();
    });
}

// =========================================================
// OLLAMA STATUS
// =========================================================

function checkOllama() {

    return new Promise(resolve => {

        const options = {

            hostname: OLLAMA_HOST,

            port: OLLAMA_PORT,

            path: "/api/tags",

            method: "GET",

            timeout: 10000
        };

        const req = http.request(
            options,
            res => {

                let data = "";

                res.setEncoding("utf8");

                res.on("data", chunk => {

                    data += chunk;

                });

                res.on("end", () => {

                    try {

                        const result =
                            JSON.parse(data);

                        const models =
                            Array.isArray(result.models)
                                ? result.models
                                : [];

                        const modelAvailable =
                            models.some(model =>
                                model &&
                                (
                                    model.name ===
                                    OLLAMA_MODEL ||

                                    model.model ===
                                    OLLAMA_MODEL
                                )
                            );

                        resolve({

                            online: true,

                            modelAvailable:
                                modelAvailable

                        });

                    } catch {

                        resolve({

                            online: false,

                            modelAvailable:
                                false

                        });
                    }
                });
            }
        );

        req.on("timeout", () => {

            req.destroy();

            resolve({

                online: false,

                modelAvailable: false

            });
        });

        req.on("error", () => {

            resolve({

                online: false,

                modelAvailable: false

            });
        });

        req.end();
    });
}

// =========================================================
// AI CHAT
// =========================================================

app.post("/api/ai/chat", async (req, res) => {

    try {

        const {
            message,
            history = [],
            plan = "free"
        } = req.body || {};

        if (
            typeof message !== "string" ||
            !message.trim()
        ) {

            return res.status(400).json({

                success: false,

                error:
                    "Please provide a message."

            });
        }

        const safeHistory =
            Array.isArray(history)

                ? history
                    .filter(item =>
                        item &&
                        (
                            item.role === "user" ||
                            item.role === "assistant"
                        ) &&
                        typeof item.content ===
                        "string"
                    )
                    .slice(-20)

                : [];

        const normalizedPlan =
            normalizePlan(plan);

        console.log("--------------------------------------");
        console.log("ZYNOVA AI REQUEST");
        console.log("Plan:", normalizedPlan);
        console.log(
            "Message:",
            message.trim()
        );

        const status =
            await checkOllama();

        if (!status.online) {

            return res.status(503).json({

                success: false,

                error:
                    "Ollama is not responding. " +
                    "Make sure Ollama is running."

            });
        }

        if (!status.modelAvailable) {

            return res.status(503).json({

                success: false,

                error:
                    `The ${OLLAMA_MODEL} model is not available.`

            });
        }

        const answer =
            await askOllama({

                message,

                history: safeHistory,

                plan: normalizedPlan

            });

        console.log(
            "ZYNOVA AI RESPONSE RECEIVED"
        );

        console.log("--------------------------------------");

        return res.json({

            success: true,

            answer: answer,

            source: "zynova-ollama",

            aiEngine: "Ollama",

            model: OLLAMA_MODEL,

            plan: normalizedPlan

        });

    } catch (error) {

        console.error(
            "ZYNOVA AI ERROR:",
            error
        );

        return res.status(500).json({

            success: false,

            error:
                "ZYNOVA AI encountered an error. " +
                "Check the server console for details."

        });
    }
});

// =========================================================
// HEALTH
// =========================================================

app.get("/api/health", async (req, res) => {

    const status =
        await checkOllama();

    res.json({

        success: true,

        service: "ZYNOVA AI",

        status: "online",

        aiEngine: "Ollama",

        model: OLLAMA_MODEL,

        ollama: status.online,

        modelAvailable:
            status.modelAvailable,

        ollamaURL:
            `http://${OLLAMA_HOST}:${OLLAMA_PORT}`,

        externalAPI: false

    });
});

// =========================================================
// HOME
// =========================================================

app.get("/", (req, res) => {

    res.sendFile(
        path.join(__dirname, "index.html")
    );
});

// =========================================================
// START SERVER
// =========================================================

app.listen(PORT, () => {

    console.log("");

    console.log(
        "======================================"
    );

    console.log(
        "        ZYNOVA AI SERVER"
    );

    console.log(
        "======================================"
    );

    console.log(
        `Local address: http://localhost:${PORT}`
    );

    console.log(
        `AI endpoint:   http://localhost:${PORT}/api/ai/chat`
    );

    console.log(
        `Health check:  http://localhost:${PORT}/api/health`
    );

    console.log(
        "--------------------------------------"
    );

    console.log(
        "AI engine:     Ollama"
    );

    console.log(
        `AI model:      ${OLLAMA_MODEL}`
    );

    console.log(
        `Ollama URL:    http://${OLLAMA_HOST}:${OLLAMA_PORT}`
    );

    console.log(
        "External API:  NOT USED"
    );

    console.log(
        "======================================"
    );

    console.log("");
});