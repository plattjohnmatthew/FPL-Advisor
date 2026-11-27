import { spawn } from "node:child_process";

const command = process.argv[2];
if (!["build", "start"].includes(command)) throw new Error("Expected build or start");
const args = ["node_modules/next/dist/bin/next", command];
if (command === "start") args.push("--hostname", "127.0.0.1", "--port", "3000");
const child = spawn(process.execPath, args, {
  stdio: "inherit",
  env: { ...process.env, FPL_NEXT_DIST_DIR: ".next-private-check" },
});
child.on("error", (error) => { console.error(error.message); process.exitCode = 1; });
child.on("exit", (code) => { process.exitCode = code ?? 1; });
