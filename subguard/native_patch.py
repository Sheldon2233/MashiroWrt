"""Adapt the installed OpenClash transport without replacing its config workflow."""


def once(text, old, new):
    if text.count(old) != 1:
        raise ValueError("Native OpenClash code differs at " + old[:64])
    return text.replace(old, new, 1)


def download_helper(text):
    marker = '    if [ "$SHOW_DOWNLOAD_PROGRESS" = "1" ] || [ "$SHOW_DOWNLOAD_PROGRESS" = "true" ]; then'
    return once(text, marker, '''    if [ -n "${OC_SUB_SOURCE:-}" ]; then
        local result rc
        case "$DOWNLOAD_URL" in
            *$'\\n'*|*$'\\r'*) LOG_WARN "Config File【$name】Invalid subscription URL"; return 1 ;;
        esac
        result=$({
            printf '%s\\n' "$DOWNLOAD_URL" "User-Agent: $DOWNLOAD_UA"
            [ -z "$ETAG_HEADER" ] || printf '%s\\n' "$ETAG_HEADER"
            [ -z "$SECRET_KEY" ] || printf 'X-Age-Public-Key: %s\\n' "$SECRET_KEY"
            printf '%s\\n' "$CUSTOM_HEADERS"
        } | /usr/libexec/mashiro-subguard "$OC_SUB_SOURCE" "$name" "$DOWNLOAD_TMP" "$HEADER_TMP")
        rc=$?
        set -- $result
        HTTP_CODE=${1:-000}
        SUB_DEFER_UNTIL=${2:-0}
        SUB_REASON=${3:-}
        if [ "$rc" -ne 0 ]; then
            if [ "$rc" -eq 3 ]; then
                LOG_WARN "Config File【$name】Subscription deferred: ${3:-cooldown} (until $SUB_DEFER_UNTIL)"
            else
                LOG_WARN "Config File【$name】Subscription download stopped (HTTP $HTTP_CODE)"
            fi
            rm -f "$HEADER_TMP" "$DOWNLOAD_TMP"
            return "$rc"
        fi
        if [ "$HTTP_CODE" = "304" ] && [ -e "$FILE_PATH" ]; then
            rm -f "$HEADER_TMP" "$DOWNLOAD_TMP"
            return 2
        fi
        if [ "$HTTP_CODE" != "200" ]; then
            rm -f "$HEADER_TMP" "$DOWNLOAD_TMP"
            return 1
        fi
    elif [ "$SHOW_DOWNLOAD_PROGRESS" = "1" ] || [ "$SHOW_DOWNLOAD_PROGRESS" = "true" ]; then''')


def update_script(text):
    # The vendor deletes its /tmp schedule stamps at service stop. Keep the
    # authoritative per-profile stamp on flash, including a deferred next run.
    text = once(text, 'router_self_proxy=$(uci_get_config "router_self_proxy" || echo 1)\nFW4=$(command -v fw4)\n', '')
    begin = text.index("kill_streaming_unlock() {")
    text = text[:begin] + text[text.index("config_test()", begin):]
    text = once(text, "subscribe_update_due()",
                '''sub_schedule_path() {
   printf '/etc/mashiro-subguard/schedule/%s' "$(printf '%s' "$1" | md5sum | cut -c1-8)"
}
save_sub_schedule() {
   local path="$1" stamp="$2"
   (umask 077; printf '%s\\n' "$stamp" > "$path.new" && mv -f "$path.new" "$path")
}
subscribe_update_due()''')
    text = once(text, 'update_state="/tmp/openclash_cfg_update_$(printf \'%s\' "$1" | md5sum | cut -c1-8)"',
                'update_state=$(sub_schedule_path "$1")')
    text = once(text, "local DEFER_ETAG_SAVE=1", '''local DEFER_ETAG_SAVE=1 OC_SUB_SOURCE=manual
if [ "$update_interval" -gt 0 ] || [ "${OC_SUB_SCHEDULE:-0}" = 1 ]; then OC_SUB_SOURCE=scheduled; fi''')
    text = once(text, '''   if [ -n "$2" ] && [ "$2" != "$CONFIG_FILE" ] && [ "$2" != "$name" ]; then
      return
   fi''', '''   if [ -n "$2" ] && [ "$2" != "$CONFIG_FILE" ] && [ "$2" != "$name" ]; then
      return
   fi
   if [ "$update_interval" -gt 0 ] || [ "${OC_SUB_SCHEDULE:-0}" = 1 ]; then
      local auto_enabled
      config_get_bool auto_enabled "$section" auto_update "$(uci_get_config auto_update || echo 0)"
      if [ "$auto_enabled" != 1 ]; then
         sub_schedule_skipped=1
         return 0
      fi
   fi''')
    text = once(text, 'LOG_TIP "Config File【$name】Custom Headers【$(echo "$sub_headers" | tr \'\\n\' \',\' | sed \'s/,$//\')】..."',
                'LOG_TIP "Config File【$name】Using custom subscription headers"')
    begin = text.index("# procd.sh takes its own service lock")
    end = text.index("server_key_match()", begin)
    text = text[:begin] + text[end:]  # no direct re-download or firewall reset on an update failure
    text = once(text, "         config_download_fallback", "         config_error")
    text = once(text, "      config_download_fallback\n   fi\n}", '''      if [ "$DOWNLOAD_RESULT" -eq 3 ]; then
         rm -f "$CFG_FILE"
         [ "$exit_code" -ne 0 ] || exit_code=3
      else
         config_error
      fi
   fi
   if [ "$update_interval" -eq 0 ] && [ "$exit_code" -eq 0 ]; then
      save_sub_schedule "$(sub_schedule_path "$name")" "$(date +%s)"
   fi
}''')
    text = once(text, '\nexit "$exit_code"', '''
if [ "${OC_SUB_REPORT:-0}" = 1 ]; then
   printf 'mashiro_result %s %s %s %s\\n' "$exit_code" "${HTTP_CODE:-000}" "${SUB_DEFER_UNTIL:-0}" "${SUB_REASON:-unknown}"
fi
exit "$exit_code"''')
    return once(text, '[ "$update_interval" -gt 0 ] && [ -n "$1" ] && date +%s > "$update_state"',
                '''if [ "$update_interval" -gt 0 ] && [ -n "$1" ] && [ "${sub_schedule_skipped:-0}" != 1 ]; then
   stamp=$(date +%s)
   if [ "${SUB_DEFER_UNTIL:-0}" -gt "$stamp" ]; then
      stamp=$((SUB_DEFER_UNTIL - update_interval * 60))
   fi
   save_sub_schedule "$update_state" "$stamp"
fi''')


def controller(text):
    text = once(text, '\tlocal no_restart = HTTP.formvalue("no_restart")',
                '''	if HTTP.formvalue("intent") ~= "refresh_subscription" then
		HTTP.write_json({status = "deferred", message = "请刷新管理页面，然后点击“刷新订阅”。"})
		return
	end
	local no_restart = HTTP.formvalue("no_restart")''')
    old_call = 'local update_result = SYS.call(string.format("/usr/share/openclash/openclash.sh %s%s >/dev/null 2>&1", UTIL.shellquote(filename), restart_arg))'
    text = once(text, old_call, '''local result = SYS.exec(string.format("OC_SUB_REPORT=1 /usr/share/openclash/openclash.sh %s%s 2>/dev/null", UTIL.shellquote(filename), restart_arg))
	local exit, code, retry_at, reason = (result or ""):match("mashiro_result (%d+) (%d%d%d) (%d+) ([%w_]+)")
	local update_result, http_code = tonumber(exit), tonumber(code) or 0''')
    # An older open editor could still submit its previously pre-checked 48 h
    # default. It may save the address, but must not silently re-enable cron.
    text = once(text, '\tlocal auto_update = HTTP.formvalue("auto_update")',
                '''	local auto_update = HTTP.formvalue("auto_update")
	if auto_update == "1" and HTTP.formvalue("schedule_from_form") ~= "1"
			and uci:get("openclash", "config", "auto_update") == "0" then
		auto_update = nil
	end''')
    text = once(text, 'message = "Config update started successfully",\n\t\t\tfilename = filename\n\t\t})\n\telse',
                '''message = "Config update started successfully",
			filename = filename,
			http_code = http_code
		})
	elseif update_result == 3 then
		HTTP.write_json({status = "deferred", reason = reason, retry_at = tonumber(retry_at),
			message = "订阅请求处于冷却期，已保留当前配置。"})
	else''')
    text = once(text, '''status = "error",
			message = luci.i18n.translate("Subscription update failed; existing configuration was kept")''', '''status = "error",
			http_code = http_code,
			reason = (http_code == 200 or http_code == 304) and "config_rejected" or
				(http_code == 0 and "download_failed" or ("http_" .. http_code)),
			message = luci.i18n.translate("Subscription update failed; existing configuration was kept")''')
    start = text.index("\tif raw_info then", text.index("function fetch_sub_info"))
    end = text.index("\n\tlocal http_match = string.match(info", start)
    text = text[:start] + "\tif not raw_info then return nil end\n\tinfo = raw_info\n" + text[end:]
    text = once(text, "\t\t\t\t\thttp_code = http_code,",
                "\t\t\t\t\thttp_code = http_code,\n\t\t\t\t\ttotal_bytes = total,\n\t\t\t\t\tused_bytes = used,\n\t\t\t\t\tremaining_bytes = total and used and (total - used) or nil,")
    text = once(text, '\tlocal providers_data = {}\n\n\tfilename = HTTP.formvalue("filename")',
                '''\tlocal providers_data = {}
	local guard = require "luci.model.openclash_subguard"
	local explicit = tostring(HTTP.formvalue("refresh")) == "1"
	local checked_at, stale, reason, retry_at

	filename = HTTP.formvalue("filename")''')
    start = text.index("\t\tif url_result then", text.index("function sub_info_get()"))
    end = text.index("\n\tif #providers_data == 0 then", start)
    text = text[:start] + '''		if url_result then
			local single = url_result.type == "single"
			local providers = single and {url_result} or url_result.providers or {}
			for _, provider in ipairs(providers) do
				local snapshot = guard.get(base, provider.url, provider.ua or sub_ua, sub_headers, explicit)
				if snapshot.reason then reason, retry_at = snapshot.reason, snapshot.retry_at end
				if snapshot.stale then stale = true end
				local info
				if snapshot.userinfo and snapshot.checked_at then
					info = fetch_sub_info(nil, nil, nil, "subscription-userinfo: " .. snapshot.userinfo .. "\\nhttp_code=200")
				elseif snapshot.quota_note and snapshot.checked_at then
					local note = snapshot.quota_note
					info = {quota_note = note, surplus = note.remaining, total = note.total,
						expire = note.expire, day_left = note.days_left}
				end
				if info then
					if not single then info.provider_name = provider.name end
					info.checked_at = snapshot.checked_at
					info.stale = snapshot.stale
					checked_at = math.min(checked_at or info.checked_at, info.checked_at)
					providers_data[#providers_data + 1] = info
				elseif #providers > 1 then
					stale = true
				end
			end
		end
	end
''' + text[end:]
    return once(text, "get_time = os.time(),\n\t\turl_result = url_result",
                "get_time = os.time(),\n\t\tchecked_at = checked_at,\n\t\tstale = stale,\n\t\treason = reason,\n\t\tretry_at = retry_at,\n\t\turl_result = url_result")


def native_status(text):
    text = once(text, '''"update_config")%>', {
            filename: filename''', '''"update_config")%>', {
            intent: 'refresh_subscription',
            filename: filename''')
    text = once(text, "var url = function(bust) { return ocJsUrl(script) +",
                "var url = function(bust) { return ocJsUrl(script) + (script === 'config_upload.js' ? '&manual=1' : '') +")
    text = once(text, "getSubscriptionInfo: function() {", "getSubscriptionInfo: function(explicit) {")
    text = once(text, '"sub_info_get")%>\', {filename: filename}', '"sub_info_get")%>\', {filename: filename, refresh: explicit ? 1 : 0}')
    text = once(text, "function refreshSubscriptionInfo() {", "function refreshSubscriptionInfo(explicit) {")
    return once(text, "SubscriptionManager.getSubscriptionInfo();\n        OverwriteSubscribeManager.load(true);",
                "SubscriptionManager.getSubscriptionInfo(explicit === true);\n        OverwriteSubscribeManager.load(true);")


def native_tile(text):
    text = text.replace("f=config_upload&v=0.48.015&", "f=config_upload&v=0.48.015-manual1&")
    text = once(text, 'title=\'<%:Refresh%>\' alt=\'<%:Refresh%>\'',
                'title=\'查询用量\' aria-label=\'查询用量\'')
    text = once(text, 'onclick=\'return sub_info_refresh_<%=idname%>(true)\'',
                'onclick=\'return sub_info_refresh_<%=idname%>(true, true)\'')
    text = once(text, 'function sub_info_refresh_<%=idname%>(force) {', 'function sub_info_refresh_<%=idname%>(force, explicit) {')
    return once(text, '"sub_info_get")%>\', {filename: "<%=filename%>"}',
                '"sub_info_get")%>\', {filename: "<%=filename%>", refresh: explicit === true ? 1 : 0}')


def native_page(text):
    text = once(text,'onclick="return refreshSubscriptionInfo()"','onclick="return refreshSubscriptionInfo(true)"')
    text = once(text,'id="refresh-subscription" title="<%:Refresh%>"','id="refresh-subscription" title="查询用量" aria-label="查询用量"')
    text = once(text,'id="update_config" title="<%:Update%>"','id="update_config" title="刷新订阅" aria-label="刷新订阅"')
    return once(text,'translate_js?f=status&v=0.48.015&','translate_js?f=status&v=0.48.015-manual1&')


def native_init(text):
    # Starting the service may find a registered profile with no local YAML
    # after a first save or a restore. Respect that profile's native schedule.
    text = once(text, '   subscribe_enable=1\n}', '''   subscribe_enable=1
   config_get_bool subscribe_auto "$section" auto_update "$(uci_get_config auto_update || echo 0)"
}''')
    text = once(text, '''cron_append "$line /usr/share/openclash/openclash.sh''',
                '''cron_append "$line OC_SUB_SCHEDULE=1 /usr/share/openclash/openclash.sh''')
    text = once(text, '''      /usr/share/openclash/openclash.sh "$RAW_CONFIG_FILE" &''',
                '''      OC_SUB_SCHEDULE=1 /usr/share/openclash/openclash.sh "$RAW_CONFIG_FILE" &''')
    return once(text, '''   if [ "$subscribe_enable" = "1" ]; then
      LOG_OUT''', '''   if [ "$subscribe_enable" = "1" ]; then
      if [ "$subscribe_auto" != "1" ]; then
         LOG_WARN "【$RAW_CONFIG_FILE】No local profile. Use Refresh Subscription to download it."
         exit 0
      fi
      LOG_OUT''')


def subscription_row(text):
    text = once(text, '{filename: "<%=filename%>"}', '{filename: "<%=filename%>", intent: "refresh_subscription"}')
    return once(text, 'value="<%:UpDate%>"', 'value="刷新订阅"')


def subscription_list(text):
    return once(text, 'o.inputtitle = translate("Update Config")', 'o.inputtitle = "刷新全部订阅"')


def editor_markup(text):
    button = '                    <button type="button" class="btn upload-btn" id="config-upload-submit" disabled><%:Add Config%></button>'
    text = once(text, button, button + '''
                    <button type="button" class="btn cancel-btn oc-hidden" id="config-upload-refresh" disabled>保存并刷新订阅</button>''')
    text = once(text, 'id="sub-retry-btn"><%:Retry%>', 'id="sub-retry-btn">重试刷新订阅')
    return once(text, 'id="sub-retry-plain-btn"><%:Retry without convert%>', 'id="sub-retry-plain-btn">用原始链接重试刷新')


def editor_script(text):
    # Both paths save through OpenClash. Only an explicit refresh goes on to
    # the native download, validation, progress, and optional activation flow.
    text = once(text, '''        var subscribePane = document.getElementById('mode-subscribe-content');''',
                '''        var refreshButton = document.getElementById('config-upload-refresh');
        if (refreshButton) refreshButton.addEventListener('click', function() {
            if (!self.isProcessing && self.currentMode === 'subscribe') {
                self.submitAttempted = true;
                self.processSubscription(true);
            }
        });

        var subscribePane = document.getElementById('mode-subscribe-content');''')
    text = once(text, "        submitBtn.disabled = !isValidFormat || this.isProcessing;",
                '''        submitBtn.disabled = !isValidFormat || this.isProcessing;
        var refreshButton = document.getElementById('config-upload-refresh');
        if (refreshButton) {
            refreshButton.classList.toggle('oc-hidden', this.currentMode !== 'subscribe');
            refreshButton.disabled = submitBtn.disabled || !url || this.currentMode !== 'subscribe';
        }''')
    text = once(text, "    processSubscription: function() {", '''    processSubscription: function(refresh) {
        if (this.isProcessing) return;''')
    text = once(text, "        statusText.textContent = this.isEditMode ? '<%:Updating subscription...%>'",
                "        this.updateSubmitButton();\n        statusText.textContent = this.isEditMode ? '<%:Updating subscription...%>'")
    text = once(text, "    resetAdvancedOptions: function() {",
                "    resetAdvancedOptions: function() {\n        this.scheduleChosen = false;")
    text = once(text, "            autoUpdateEnable.addEventListener('change', function() {",
                "            autoUpdateEnable.addEventListener('change', function(event) {\n                if (event.isTrusted) self.scheduleChosen = true;")
    text = once(text, "            auto_update: autoUpdate ? '1' : '0',",
                "            schedule_from_form: this.scheduleChosen ? '1' : '0',\n            auto_update: autoUpdate ? '1' : '0',")
    text = once(text, "            self.runSubscription(params);", '''            if (refresh === true) {
                self.runSubscription(params);
            } else {
                XHR.get('<%=url("admin", "services", "openclash", "add_subscription")%>', params, function(x, data) {
                    if (x && x.status === 200 && data && data.status === 'success') {
                        finishSave();
                    } else {
                        self.handleError(data && data.message || '<%:Failed to update subscription%>');
                    }
                });
            }''')
    text = once(text, "                        filename: params.name,\n                        no_restart: '1'",
                "                        filename: params.name,\n                        intent: 'refresh_subscription',\n                        no_restart: '1'")
    return once(text, "        cancelBtn.disabled = false;\n    }\n};\n\n// start flow",
                "        cancelBtn.disabled = false;\n        this.updateSubmitButton();\n    }\n};\n\n// start flow")


PATCHES = {
    "/usr/share/openclash/openclash_curl.sh": ("openclash_curl.sh", download_helper),
    "/usr/share/openclash/openclash.sh": ("openclash.sh", update_script),
    "/usr/lib/lua/luci/controller/openclash.lua": ("openclash.lua", controller),
    "/www/luci-static/resources/openclash/js/status.js": ("status.js", native_status),
    "/usr/lib/lua/luci/view/openclash/sub_info_show.htm": ("sub_info_show.htm", native_tile),
    "/usr/lib/lua/luci/view/openclash/status.htm": ("status.htm", native_page),
    "/etc/init.d/openclash": ("init.openclash", native_init),
    "/usr/lib/lua/luci/view/openclash/update_config.htm": ("update_config.htm", subscription_row),
    "/usr/lib/lua/luci/model/cbi/openclash/config-subscribe.lua": ("config-subscribe.lua", subscription_list),
    "/usr/lib/lua/luci/view/openclash/config_upload.htm": ("config_upload.htm", editor_markup),
    "/www/luci-static/resources/openclash/js/config_upload.js": ("config_upload.js", editor_script),
}
