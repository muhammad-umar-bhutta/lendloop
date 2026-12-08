// Error workflow: every LendLoop workflow points here, so a failure after
// all retries is logged in one place with a link to the failed execution.
// Swap the log line for a Slack/PagerDuty/email node in production.
const e = $input.first().json;
const summary = {
  workflow: e.workflow && e.workflow.name,
  failedNode: e.execution && e.execution.lastNodeExecuted,
  message: e.execution && e.execution.error && e.execution.error.message,
  executionUrl: e.execution && e.execution.url,
  at: new Date().toISOString(),
};
console.error('[lendloop-automation-failure]', JSON.stringify(summary));
return [{ json: summary }];
