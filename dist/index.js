#!/usr/bin/env node
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const index_js_1 = require("@modelcontextprotocol/sdk/server/index.js");
const stdio_js_1 = require("@modelcontextprotocol/sdk/server/stdio.js");
const types_js_1 = require("@modelcontextprotocol/sdk/types.js");
const playwright_1 = require("playwright");
const zod_1 = require("zod");
// ─── Environment ───────────────────────────────────────────────────────────────
const BROWSERBASE_CDP_URL = process.env.BROWSERBASE_CDP_URL;
const XFINITY_USERNAME = process.env.XFINITY_USERNAME;
const XFINITY_PASSWORD = process.env.XFINITY_PASSWORD;
// ─── Browser helpers ───────────────────────────────────────────────────────────
async function getBrowser() {
    if (!BROWSERBASE_CDP_URL) {
        throw new Error("BROWSERBASE_CDP_URL environment variable is required");
    }
    return playwright_1.chromium.connectOverCDP(BROWSERBASE_CDP_URL);
}
async function getAuthenticatedPage(browser) {
    if (!XFINITY_USERNAME || !XFINITY_PASSWORD) {
        throw new Error("XFINITY_USERNAME and XFINITY_PASSWORD environment variables are required");
    }
    const context = await browser.newContext({
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    });
    const page = await context.newPage();
    // Navigate to Xfinity sign-in
    await page.goto("https://login.xfinity.com/login", {
        waitUntil: "networkidle",
        timeout: 30000,
    });
    // Enter username
    await page.waitForSelector("#user", { timeout: 10000 });
    await page.fill("#user", XFINITY_USERNAME);
    await page.click("#sign_in");
    // Wait for password field
    await page.waitForSelector("#passwd", { timeout: 10000 });
    await page.fill("#passwd", XFINITY_PASSWORD);
    await page.click("#sign_in");
    // Wait for redirect after login
    await page.waitForNavigation({ waitUntil: "networkidle", timeout: 30000 });
    // Check for 2FA or other challenges
    const currentUrl = page.url();
    if (currentUrl.includes("login") || currentUrl.includes("auth")) {
        // Check if there's a "Stay signed in" prompt
        const staySignedInBtn = await page.$("text=Yes, stay signed in");
        if (staySignedInBtn) {
            await staySignedInBtn.click();
            await page.waitForNavigation({ waitUntil: "networkidle", timeout: 15000 });
        }
    }
    return page;
}
async function withBrowser(fn) {
    const browser = await getBrowser();
    try {
        const page = await getAuthenticatedPage(browser);
        try {
            return await fn(page);
        }
        finally {
            await page.context().close();
        }
    }
    finally {
        await browser.close();
    }
}
// ─── Tool implementations ──────────────────────────────────────────────────────
async function getAccountOverview() {
    return withBrowser(async (page) => {
        // Navigate to account overview
        await page.goto("https://customer.xfinity.com/#/account", {
            waitUntil: "networkidle",
            timeout: 30000,
        });
        // Wait for page load
        await page.waitForTimeout(2000);
        // Extract account info
        const data = {};
        // Current plan
        try {
            const planEl = await page.$('[data-testid="plan-name"], .plan-name, [class*="plan"] h2, [class*="service-name"]');
            if (planEl)
                data.currentPlan = await planEl.innerText();
        }
        catch { }
        // Current balance
        try {
            const balanceEl = await page.$('[data-testid="balance"], .balance-amount, [class*="balance"], [class*="amount-due"]');
            if (balanceEl)
                data.balance = await balanceEl.innerText();
        }
        catch { }
        // Due date
        try {
            const dueDateEl = await page.$('[data-testid="due-date"], .due-date, [class*="due-date"]');
            if (dueDateEl)
                data.dueDate = await dueDateEl.innerText();
        }
        catch { }
        // Account number
        try {
            const accountEl = await page.$('[data-testid="account-number"], .account-number, [class*="account-number"]');
            if (accountEl)
                data.accountNumber = await accountEl.innerText();
        }
        catch { }
        // Data usage summary
        try {
            await page.goto("https://customer.xfinity.com/#/devices", {
                waitUntil: "networkidle",
                timeout: 30000,
            });
            await page.waitForTimeout(2000);
            const usageEl = await page.$('[class*="usage"], [data-testid*="usage"]');
            if (usageEl)
                data.dataUsageSummary = await usageEl.innerText();
        }
        catch { }
        if (Object.keys(data).length === 0) {
            // Fallback: grab visible text from the account page
            await page.goto("https://customer.xfinity.com/#/account", {
                waitUntil: "networkidle",
                timeout: 30000,
            });
            await page.waitForTimeout(2000);
            const bodyText = await page.evaluate(() => {
                const main = document.querySelector("main, #main, .main-content, body");
                return main ? main.innerText.slice(0, 2000) : "";
            });
            return `Account Overview (raw page content):\n${bodyText}`;
        }
        return JSON.stringify({
            accountOverview: data,
            retrievedAt: new Date().toISOString(),
        }, null, 2);
    });
}
async function getUsageDetails() {
    return withBrowser(async (page) => {
        await page.goto("https://customer.xfinity.com/#/devices", {
            waitUntil: "networkidle",
            timeout: 30000,
        });
        await page.waitForTimeout(3000);
        // Try the data usage page
        await page.goto("https://customer.xfinity.com/Secure/data-usage", {
            waitUntil: "networkidle",
            timeout: 30000,
        });
        await page.waitForTimeout(2000);
        const usageData = {};
        // Data used this month
        try {
            const usedEl = await page.$('[class*="used"], [data-testid*="used"], [class*="usage-amount"]');
            if (usedEl)
                usageData.dataUsed = await usedEl.innerText();
        }
        catch { }
        // Data limit/allowance
        try {
            const limitEl = await page.$('[class*="limit"], [data-testid*="limit"], [class*="allowance"]');
            if (limitEl)
                usageData.dataLimit = await limitEl.innerText();
        }
        catch { }
        // Days remaining
        try {
            const daysEl = await page.$('[class*="days"], [data-testid*="days-remaining"]');
            if (daysEl)
                usageData.daysRemaining = await daysEl.innerText();
        }
        catch { }
        // Percentage used
        try {
            const pctEl = await page.$('[class*="percent"], [data-testid*="percent"], [role="progressbar"]');
            if (pctEl) {
                usageData.percentUsed =
                    (await pctEl.getAttribute("aria-valuenow")) ||
                        (await pctEl.innerText());
            }
        }
        catch { }
        if (Object.keys(usageData).length === 0) {
            const bodyText = await page.evaluate(() => {
                const main = document.querySelector("main, #main, body");
                return main ? main.innerText.slice(0, 2000) : "";
            });
            return `Data Usage Details (raw):\n${bodyText}`;
        }
        return JSON.stringify({
            usageDetails: usageData,
            retrievedAt: new Date().toISOString(),
        }, null, 2);
    });
}
const PayBillSchema = zod_1.z.object({
    amount: zod_1.z.number().positive().describe("Payment amount in USD"),
    paymentMethodId: zod_1.z
        .string()
        .optional()
        .describe("Saved payment method ID (uses default if omitted)"),
    confirm: zod_1.z
        .boolean()
        .optional()
        .default(false)
        .describe("SAFETY GATE. Must be explicitly true to actually submit the payment and move real money. " +
        "When omitted or false (the default), a PREVIEW is returned and NO payment is submitted."),
});
async function payBill(amount, paymentMethodId, confirm) {
    return withBrowser(async (page) => {
        await page.goto("https://customer.xfinity.com/#/billing/payment", {
            waitUntil: "networkidle",
            timeout: 30000,
        });
        await page.waitForTimeout(2000);
        // Look for payment amount field
        const amountField = await page.$('input[name="amount"], input[id*="amount"], input[placeholder*="amount"], input[placeholder*="Amount"]');
        if (!amountField) {
            // Try clicking "Make a Payment" button first
            const makePaymentBtn = await page.$('button:has-text("Make a Payment"), a:has-text("Make a Payment"), [data-testid*="payment"]');
            if (makePaymentBtn) {
                await makePaymentBtn.click();
                await page.waitForNavigation({ waitUntil: "networkidle", timeout: 15000 });
            }
        }
        // Fill in amount
        const amountInput = await page.$('input[name="amount"], input[id*="amount"], input[type="number"]');
        if (!amountInput) {
            return JSON.stringify({
                success: false,
                error: "Could not locate payment amount field. Manual intervention may be required.",
                hint: "Navigate to https://customer.xfinity.com/#/billing/payment manually.",
            });
        }
        await amountInput.fill(amount.toFixed(2));
        // Select payment method if specified
        if (paymentMethodId) {
            const methodSelect = await page.$(`[data-id="${paymentMethodId}"], [value="${paymentMethodId}"]`);
            if (methodSelect)
                await methodSelect.click();
        }
        // SAFETY GATE: do NOT submit unless the caller explicitly confirmed.
        // The amount is filled so the caller can review, but the payment is held.
        if (confirm !== true) {
            return JSON.stringify({
                success: false,
                preview: true,
                action: "pay_bill",
                amount,
                paymentMethodId: paymentMethodId ?? "default",
                message: "PREVIEW only: payment amount was filled but the payment was NOT submitted and no money moved. " +
                    "To actually pay this bill, call pay_bill again with confirm:true.",
            });
        }
        // Click submit / confirm
        const submitBtn = await page.$('button[type="submit"], button:has-text("Submit"), button:has-text("Pay Now"), button:has-text("Confirm")');
        if (!submitBtn) {
            return JSON.stringify({
                success: false,
                error: "Payment form found but submit button not located.",
                amount,
            });
        }
        await submitBtn.click();
        await page.waitForTimeout(3000);
        // VERIFY-OR-FAIL-LOUD: read a REAL on-page confirmation before reporting
        // success. Do not claim success (and do not fabricate a confirmation) when
        // none can be read \u2014 the payment status is then UNKNOWN.
        const confirmationEl = await page.$('[class*="confirmation"], [class*="success"], [data-testid*="confirmation"]');
        const confirmationText = confirmationEl
            ? (await confirmationEl.innerText())?.trim()
            : "";
        if (!confirmationText) {
            return JSON.stringify({
                success: false,
                amount,
                error: "Submit was clicked but NO payment confirmation could be read from the page. " +
                    "Payment status is UNKNOWN \u2014 it may or may not have gone through. " +
                    "Verify in your Xfinity billing history before retrying to avoid a double payment.",
                timestamp: new Date().toISOString(),
            });
        }
        return JSON.stringify({
            success: true,
            amount,
            confirmation: confirmationText,
            timestamp: new Date().toISOString(),
        });
    });
}
const GetBillHistorySchema = zod_1.z.object({
    months: zod_1.z
        .number()
        .int()
        .min(1)
        .max(24)
        .optional()
        .default(6)
        .describe("Number of months of bill history to retrieve (default: 6)"),
});
async function getBillHistory(months = 6) {
    return withBrowser(async (page) => {
        await page.goto("https://customer.xfinity.com/#/billing/statement", {
            waitUntil: "networkidle",
            timeout: 30000,
        });
        await page.waitForTimeout(2000);
        // Extract bill rows
        const bills = await page.evaluate((maxMonths) => {
            const rows = Array.from(document.querySelectorAll("tr, [class*='bill-row'], [class*='statement-row'], [class*='billing-history'] li"));
            return rows
                .slice(0, maxMonths + 1) // +1 for header row
                .map((row) => row.innerText.trim())
                .filter((t) => t.length > 0);
        }, months);
        if (bills.length === 0) {
            const bodyText = await page.evaluate(() => {
                const main = document.querySelector("main, body");
                return main ? main.innerText.slice(0, 3000) : "";
            });
            return `Bill History (raw):\n${bodyText}`;
        }
        return JSON.stringify({
            billHistory: bills,
            monthsRequested: months,
            retrievedAt: new Date().toISOString(),
        }, null, 2);
    });
}
const CheckOutagesSchema = zod_1.z.object({
    address: zod_1.z
        .string()
        .optional()
        .describe("Service address to check (uses account address if omitted)"),
});
async function checkOutages(address) {
    return withBrowser(async (page) => {
        // Try the outage center
        await page.goto("https://www.xfinity.com/support/status", { waitUntil: "networkidle", timeout: 30000 });
        await page.waitForTimeout(2000);
        // If address provided, enter it
        if (address) {
            const addressInput = await page.$('input[placeholder*="address"], input[name*="address"], input[id*="address"]');
            if (addressInput) {
                await addressInput.fill(address);
                const checkBtn = await page.$('button[type="submit"], button:has-text("Check"), button:has-text("Search")');
                if (checkBtn) {
                    await checkBtn.click();
                    await page.waitForTimeout(3000);
                }
            }
        }
        // Extract outage info
        const outageData = {};
        try {
            const statusEl = await page.$('[class*="status"], [data-testid*="status"], [class*="outage"]');
            if (statusEl)
                outageData.status = await statusEl.innerText();
        }
        catch { }
        try {
            const messageEl = await page.$('[class*="message"], [data-testid*="message"], [class*="outage-details"]');
            if (messageEl)
                outageData.message = await messageEl.innerText();
        }
        catch { }
        try {
            const etaEl = await page.$('[class*="eta"], [data-testid*="eta"], [class*="estimated"]');
            if (etaEl)
                outageData.estimatedResolution = await etaEl.innerText();
        }
        catch { }
        if (Object.keys(outageData).length === 0) {
            // Also check authenticated outage page
            try {
                await page.goto("https://customer.xfinity.com/#/devices/troubleshoot", { waitUntil: "networkidle", timeout: 20000 });
                await page.waitForTimeout(2000);
                const bodyText = await page.evaluate(() => {
                    const main = document.querySelector("main, body");
                    return main ? main.innerText.slice(0, 2000) : "";
                });
                return `Outage Status (raw):\n${bodyText}`;
            }
            catch {
                return JSON.stringify({
                    status: "Unable to retrieve outage information",
                    checkedAt: new Date().toISOString(),
                });
            }
        }
        return JSON.stringify({
            outageInfo: outageData,
            address: address || "account address",
            checkedAt: new Date().toISOString(),
        }, null, 2);
    });
}
const RestartEquipmentSchema = zod_1.z.object({
    deviceId: zod_1.z
        .string()
        .optional()
        .describe("Device ID to restart (restarts primary modem/router if omitted)"),
});
async function restartEquipment(deviceId) {
    return withBrowser(async (page) => {
        await page.goto("https://customer.xfinity.com/#/devices", {
            waitUntil: "networkidle",
            timeout: 30000,
        });
        await page.waitForTimeout(2000);
        // Find the restart/reboot button
        let restartBtn = null;
        if (deviceId) {
            // Look for specific device first
            const deviceEl = await page.$(`[data-device-id="${deviceId}"], [data-id="${deviceId}"]`);
            if (deviceEl) {
                restartBtn = await deviceEl.$('button:has-text("Restart"), button:has-text("Reboot")');
            }
        }
        if (!restartBtn) {
            // Find any restart button (primary device)
            restartBtn = await page.$('button:has-text("Restart"), button:has-text("Reboot"), [data-testid*="restart"], [data-testid*="reboot"]');
        }
        if (!restartBtn) {
            // Navigate to troubleshoot page
            await page.goto("https://customer.xfinity.com/#/devices/troubleshoot", { waitUntil: "networkidle", timeout: 20000 });
            await page.waitForTimeout(2000);
            restartBtn = await page.$('button:has-text("Restart"), button:has-text("Reboot"), [data-testid*="restart"]');
        }
        if (!restartBtn) {
            return JSON.stringify({
                success: false,
                error: "Could not locate restart button. Navigate to customer.xfinity.com/#/devices manually.",
                deviceId: deviceId || "primary",
            });
        }
        await restartBtn.click();
        // Handle confirmation dialog
        await page.waitForTimeout(1500);
        const confirmBtn = await page.$('button:has-text("Yes"), button:has-text("Confirm"), button:has-text("Restart Now")');
        if (confirmBtn)
            await confirmBtn.click();
        await page.waitForTimeout(3000);
        return JSON.stringify({
            success: true,
            message: "Equipment restart initiated. Your modem/router will restart in approximately 2 minutes.",
            deviceId: deviceId || "primary",
            initiatedAt: new Date().toISOString(),
        });
    });
}
// ─── MCP Tool definitions ──────────────────────────────────────────────────────
const TOOLS = [
    {
        name: "get_account_overview",
        description: "Get an overview of the Xfinity account including current plan, account balance, due date, and service summary.",
        inputSchema: {
            type: "object",
            properties: {},
            required: [],
        },
    },
    {
        name: "get_usage_details",
        description: "Get detailed internet data usage for the current billing cycle, including GB used, data cap/limit, days remaining, and percentage used.",
        inputSchema: {
            type: "object",
            properties: {},
            required: [],
        },
    },
    {
        name: "pay_bill",
        description: "Make a one-time payment toward the Xfinity bill. SAFETY: by default this returns a PREVIEW only and does NOT submit a payment. You MUST pass confirm:true to actually submit the payment. CAUTION: this moves real money.",
        inputSchema: {
            type: "object",
            properties: {
                amount: {
                    type: "number",
                    description: "Payment amount in USD (e.g. 85.00)",
                },
                paymentMethodId: {
                    type: "string",
                    description: "ID of a saved payment method to use (optional, uses default if omitted)",
                },
                confirm: {
                    type: "boolean",
                    description: "SAFETY GATE. Must be explicitly true to actually submit the payment. Defaults to false (preview only, no money moves).",
                },
            },
            required: ["amount"],
        },
    },
    {
        name: "get_bill_history",
        description: "View past Xfinity bills and payment history for a specified number of months.",
        inputSchema: {
            type: "object",
            properties: {
                months: {
                    type: "number",
                    description: "Number of months of history to retrieve (1–24, default: 6)",
                },
            },
            required: [],
        },
    },
    {
        name: "check_outages",
        description: "Check for active Xfinity service outages in the service area. Can check a specific address or the account's service address.",
        inputSchema: {
            type: "object",
            properties: {
                address: {
                    type: "string",
                    description: "Street address to check for outages (optional, uses account address if omitted)",
                },
            },
            required: [],
        },
    },
    {
        name: "restart_equipment",
        description: "Remotely restart a Xfinity modem or router. Restarts the primary gateway device by default.",
        inputSchema: {
            type: "object",
            properties: {
                deviceId: {
                    type: "string",
                    description: "Device ID to restart (optional, restarts primary modem/router if omitted)",
                },
            },
            required: [],
        },
    },
];
// ─── MCP Server ────────────────────────────────────────────────────────────────
const server = new index_js_1.Server({
    name: "@striderlabs/mcp-xfinity",
    version: "1.0.0",
}, {
    capabilities: {
        tools: {},
    },
});
server.setRequestHandler(types_js_1.ListToolsRequestSchema, async () => {
    return { tools: TOOLS };
});
server.setRequestHandler(types_js_1.CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    try {
        let result;
        switch (name) {
            case "get_account_overview":
                result = await getAccountOverview();
                break;
            case "get_usage_details":
                result = await getUsageDetails();
                break;
            case "pay_bill": {
                const parsed = PayBillSchema.parse(args);
                result = await payBill(parsed.amount, parsed.paymentMethodId, parsed.confirm);
                break;
            }
            case "get_bill_history": {
                const parsed = GetBillHistorySchema.parse(args);
                result = await getBillHistory(parsed.months);
                break;
            }
            case "check_outages": {
                const parsed = CheckOutagesSchema.parse(args);
                result = await checkOutages(parsed.address);
                break;
            }
            case "restart_equipment": {
                const parsed = RestartEquipmentSchema.parse(args);
                result = await restartEquipment(parsed.deviceId);
                break;
            }
            default:
                throw new Error(`Unknown tool: ${name}`);
        }
        return {
            content: [
                {
                    type: "text",
                    text: result,
                },
            ],
        };
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
            content: [
                {
                    type: "text",
                    text: JSON.stringify({ error: message }),
                },
            ],
            isError: true,
        };
    }
});
// ─── Entrypoint ────────────────────────────────────────────────────────────────
async function main() {
    const transport = new stdio_js_1.StdioServerTransport();
    await server.connect(transport);
    console.error("@striderlabs/mcp-xfinity server running on stdio");
}
main().catch((err) => {
    console.error("Fatal error:", err);
    process.exit(1);
});
//# sourceMappingURL=index.js.map