-- Keep subscription addresses out of process listings and temporary files.
local nixio = require "nixio"
local json = require "luci.jsonc"
local M = {}

-- An empty native header cache is conclusive for ordinary HTTP subscriptions.
-- Existing entries from before the per-profile field was added are resolved by
-- the full native endpoint, which also handles usage URL overrides and providers.
function M.empty_snapshot(profile)
	if profile == "oixCloud" then return nil end
	local raw = require("nixio.fs").readfile("/etc/mashiro-subguard/ledger.json")
	if not raw then return nil end
	local ok, state = pcall(json.parse, raw)
	if not ok or type(state) ~= "table" or state.version ~= 1
			or type(state.samples) ~= "table" or type(state.accounts) ~= "table" then return nil end
	for _, sample in pairs(state.samples) do
		if (sample.userinfo or sample.quota_note) and (not sample.profile or sample.profile == profile) then return nil end
	end
	local account = state.accounts[profile]
	if account and (account.hold_until or 0) > os.time() then
		return {providers = {}, stale = true, reason = account.reason, retry_at = account.hold_until}
	end
	return {providers = {}}
end

function M.get(profile, endpoint, ua, headers, explicit)
	local failure = explicit and {stale = true, reason = "query_failed"} or {}
	if not profile or not endpoint or endpoint:find("[\r\n]") then return failure end
	-- LuCI's input handler may already have closed fd 0. Keep it occupied
	-- while creating the pipes so dup2() always installs a new child stdin.
	local stdin_slot = nixio.open("/dev/null", "r")
	if not stdin_slot then return failure end
	local input, writer = nixio.pipe()
	if not input then stdin_slot:close(); return failure end
	local reader, output = nixio.pipe()
	if not reader then stdin_slot:close(); input:close(); writer:close(); return failure end
	local pid = nixio.fork()
	stdin_slot:close()
	if pid == 0 then
		writer:close(); reader:close()
		nixio.dup(input, nixio.stdin)
		nixio.dup(output, nixio.stdout)
		input:close(); output:close()
		nixio.exec("/usr/libexec/mashiro-subguard", explicit and "quota" or "read", profile)
		os.exit(1)
	end
	input:close(); output:close()
	if not pid then writer:close(); reader:close(); return failure end
	local payload = endpoint .. "\nUser-Agent: " .. (ua or "clash") .. "\n" .. (headers or "") .. "\n"
	local sent = 0
	while sent < #payload do
		local count = writer:write(payload:sub(sent + 1))
		if not count or count == 0 then break end
		sent = sent + count
	end
	writer:close()
	local chunks = {}
	while true do
		local chunk = reader:read(4096)
		if not chunk or #chunk == 0 then break end
		chunks[#chunks + 1] = chunk
	end
	reader:close()
	nixio.waitpid(pid)
	local ok, value = pcall(json.parse, table.concat(chunks))
	return ok and type(value) == "table" and value or failure
end

return M
