#!/usr/bin/env node
/**
 * Builds the importable n8n workflow JSON in n8n/workflows/ from readable
 * sources in n8n/src/. Code nodes are assembled from the shared HMAC helper
 * plus one script each, so signing logic lives in one file and is unit
 * tested (tests/n8n-code.test.ts).
 *
 * Secrets never appear here: Code nodes read them from the n8n container's
 * environment ($env) at run time. `npm run n8n:build` regenerates the files;
 * `npm run n8n:check` fails if the committed JSON is stale or contains
 * anything that looks like a secret.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const src = (name) => readFileSync(join(root, "src", name), "utf8").trim();
const HMAC = src("hmac.js");

const ERROR_WORKFLOW_ID = "llErrorHandler01";
const RETRY = { retryOnFail: true, maxTries: 3, waitBetweenTries: 2000 };

let nodeSeq = 0;
function node(name, type, typeVersion, position, parameters, extra = {}) {
  nodeSeq += 1;
  return {
    id: `00000000-0000-4000-8000-${String(nodeSeq).padStart(12, "0")}`,
    name,
    type,
    typeVersion,
    position,
    parameters,
    ...extra,
  };
}

const code = (name, position, file, { withHmac = true, ...extra } = {}) =>
  node(
    name,
    "n8n-nodes-base.code",
    2,
    position,
    { jsCode: withHmac ? `${HMAC}\n\n${src(file)}\n` : `${src(file)}\n` },
    extra,
  );

const signedPost = (name, position, path) =>
  node(
    name,
    "n8n-nodes-base.httpRequest",
    4.2,
    position,
    {
      method: "POST",
      url: `={{ $env.CONVEX_SITE_URL }}${path}`,
      sendHeaders: true,
      headerParameters: {
        parameters: [
          { name: "X-LendLoop-Timestamp", value: "={{ $json.timestamp }}" },
          { name: "X-LendLoop-Signature", value: "={{ $json.signature }}" },
        ],
      },
      sendBody: true,
      contentType: "raw",
      rawContentType: "application/json",
      body: "={{ $json.body }}",
      options: { timeout: 10000 },
    },
    RETRY,
  );

const respond = (name, position, status, body) =>
  node(name, "n8n-nodes-base.respondToWebhook", 1.1, position, {
    respondWith: "json",
    responseBody: JSON.stringify(body),
    options: { responseCode: status },
  });

/** Wires nodes in a chain; `[from, to, outputIndex]`. */
function connect(...edges) {
  const connections = {};
  for (const [from, to, output = 0] of edges) {
    const main = (connections[from.name] ??= { main: [] }).main;
    while (main.length <= output) main.push([]);
    main[output].push({ node: to.name, type: "main", index: 0 });
  }
  return connections;
}

const settings = (extra = {}) => ({
  executionOrder: "v1",
  errorWorkflow: ERROR_WORKFLOW_ID,
  saveManualExecutions: true,
  callerPolicy: "workflowsFromSameOwner",
  ...extra,
});

// ---------------------------------------------------------------------------
// 1. Loan request notifications (Convex -> n8n webhook)
// ---------------------------------------------------------------------------
function requestNotifications() {
  nodeSeq = 100;
  const webhook = node(
    "Loan event webhook",
    "n8n-nodes-base.webhook",
    2,
    [0, 0],
    {
      httpMethod: "POST",
      path: "lendloop-loan-events",
      responseMode: "responseNode",
      options: { rawBody: true },
    },
    { webhookId: "4b7c3a2e-1f0d-4c55-9a51-1e2d3c4b5a60" },
  );
  const verify = code("Verify signature", [220, 0], "verify-loan-event.js");
  const isValid = node("Signature valid?", "n8n-nodes-base.if", 2.2, [440, 0], {
    conditions: {
      options: { caseSensitive: true, leftValue: "", typeValidation: "strict", version: 2 },
      conditions: [
        {
          id: "c0a8e1f2-0000-4000-8000-000000000001",
          leftValue: "={{ $json.valid }}",
          rightValue: true,
          operator: { type: "boolean", operation: "true", singleValue: true },
        },
      ],
      combinator: "and",
    },
    options: {},
  });
  const accepted = respond("Respond 202 Accepted", [660, -100], 202, { accepted: true });
  const rejected = respond("Respond 401 Invalid signature", [660, 120], 401, {
    error: "invalid signature",
  });
  const notify = code("Send notification (mock)", [880, -100], "send-loan-notification.js", {
    onError: "continueErrorOutput",
  });
  const failed = code("Mark notification failed", [1100, 40], "mark-notification-failed.js", {
    withHmac: false,
  });
  const sign = code("Sign write-back", [1320, -100], "sign-write-back.js");
  const writeBack = signedPost("Record result in Convex", [1540, -100], "/automation/events");

  return {
    id: "llLoanNotify0001",
    name: "LendLoop - Loan request notifications",
    active: false,
    nodes: [webhook, verify, isValid, accepted, rejected, notify, failed, sign, writeBack],
    connections: connect(
      [webhook, verify],
      [verify, isValid],
      [isValid, accepted, 0],
      [isValid, rejected, 1],
      [accepted, notify],
      [notify, sign, 0],
      [notify, failed, 1],
      [failed, sign],
      [sign, writeBack],
    ),
    settings: settings({ saveDataSuccessExecution: "all", saveDataErrorExecution: "all" }),
    pinData: {},
    tags: [],
  };
}

// ---------------------------------------------------------------------------
// 2. Daily overdue reminders (n8n -> Convex HTTP endpoints)
// ---------------------------------------------------------------------------
function overdueReminders() {
  nodeSeq = 200;
  const schedule = node("Every day at 09:00", "n8n-nodes-base.scheduleTrigger", 1.2, [0, 0], {
    rule: { interval: [{ field: "cronExpression", expression: "0 9 * * *" }] },
  });
  // Lets you run the job on demand (UI "Execute workflow" or `n8n execute`).
  const manual = node("Run now (manual)", "n8n-nodes-base.manualTrigger", 1, [0, 200], {});
  const signQuery = code("Sign overdue query", [220, 0], "sign-overdue-query.js");
  const fetchOverdue = signedPost("Fetch overdue loans", [440, 0], "/automation/overdue-loans");
  const split = node("One item per loan", "n8n-nodes-base.splitOut", 1, [660, 0], {
    fieldToSplitOut: "loans",
    options: {},
  });
  const remind = code("Send reminders (mock)", [880, 0], "send-overdue-reminders.js", {
    withHmac: true,
  });
  const sign = code("Sign write-back", [1100, 0], "sign-write-back.js");
  const writeBack = signedPost("Record reminders in Convex", [1320, 0], "/automation/events");

  return {
    id: "llOverdueDaily01",
    name: "LendLoop - Daily overdue reminders",
    active: false,
    nodes: [schedule, manual, signQuery, fetchOverdue, split, remind, sign, writeBack],
    connections: connect(
      [schedule, signQuery],
      [manual, signQuery],
      [signQuery, fetchOverdue],
      [fetchOverdue, split],
      [split, remind],
      [remind, sign],
      [sign, writeBack],
    ),
    settings: settings({ saveDataSuccessExecution: "all", saveDataErrorExecution: "all" }),
    pinData: {},
    tags: [],
  };
}

// ---------------------------------------------------------------------------
// 3. Error handler (target of every workflow's errorWorkflow setting)
// ---------------------------------------------------------------------------
function errorHandler() {
  nodeSeq = 300;
  const trigger = node("On workflow error", "n8n-nodes-base.errorTrigger", 1, [0, 0], {});
  const log = code("Log failure", [220, 0], "log-workflow-error.js", { withHmac: false });
  return {
    id: ERROR_WORKFLOW_ID,
    name: "LendLoop - Automation error handler",
    active: false,
    nodes: [trigger, log],
    connections: connect([trigger, log]),
    settings: { executionOrder: "v1", saveDataErrorExecution: "all" },
    pinData: {},
    tags: [],
  };
}

const WORKFLOWS = {
  "loan-request-notifications.json": requestNotifications,
  "daily-overdue-reminders.json": overdueReminders,
  "error-handler.json": errorHandler,
};

/** Patterns that must never appear in exported workflow JSON. */
const SECRET_PATTERNS = [
  /sk_(test|live)_[A-Za-z0-9]{10,}/, // Clerk secret keys
  /"(secret|password|apiKey|token)"\s*:\s*"[^"={]/i, // literal secret-like params
  /HMAC_SECRET_[A-Z_]+\s*[:=]\s*['"][^'"]+['"]/, // inlined secret values
];

function render(build) {
  return `${JSON.stringify(build(), null, 2)}\n`;
}

const mode = process.argv[2] ?? "build";
let failed = false;
for (const [file, build] of Object.entries(WORKFLOWS)) {
  const path = join(root, "workflows", file);
  const content = render(build);
  const leak = SECRET_PATTERNS.find((p) => p.test(content));
  if (leak) {
    console.error(`${file}: looks like it contains a secret (${leak})`);
    failed = true;
  }
  if (mode === "check") {
    let current = "";
    try {
      current = readFileSync(path, "utf8");
    } catch {}
    if (current !== content) {
      console.error(`${file} is out of date; run npm run n8n:build`);
      failed = true;
    }
  } else if (!leak) {
    writeFileSync(path, content);
    console.log(`wrote n8n/workflows/${file}`);
  }
}
if (failed) process.exit(1);
