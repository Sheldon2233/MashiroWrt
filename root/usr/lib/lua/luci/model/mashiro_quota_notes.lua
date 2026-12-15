local fs=require "nixio.fs"

local function read(path)
    local st=fs.lstat(path)
    if not st or st.type~="reg" or st.size>4194304 then return nil end
    local f=io.open(path,"r");if not f then return nil end
    local q={ok=false,updated_at=st.mtime};local inside=false
    for l in f:lines() do
        if l:match("^proxies%s*:") then inside=true
        elseif inside and l:match("^%S") and not l:match("^%-") then break end
        if inside and #l<4096 then
            local label=l:match("[{,%s%-][\"']?name[\"']?%s*:%s*[\"']?([^\"',}]+)")
            if label then
                if label:find("剩余流量",1,true) or label:find("剩餘流量",1,true) then
                    q.remaining=label:match("(%d+%.?%d*%s*[kKmMgGtTpP][iI]?[Bb])") or
                        label:match("(%d+%.?%d*%s*[Bb])") or q.remaining
                elseif label:find("总流量",1,true) or label:find("總流量",1,true) then
                    q.total=label:match("(%d+%.?%d*%s*[kKmMgGtTpP][iI]?[Bb])") or q.total
                elseif label:find("到期",1,true) then q.expire=label:match("(%d%d%d%d[-/]%d%d?[-/]%d%d?)") or q.expire
                elseif label:find("重置",1,true) then q.reset=tonumber(label:match("(%d+)%s*天")) or q.reset end
                if not label:find("重置",1,true) and (label:find("剩余",1,true) or label:find("剩餘",1,true) or label:find("到期",1,true)) then
                    q.days_left=tonumber(label:match("(%d+)%s*天")) or q.days_left
                end
            end
        end
    end
    f:close()
    -- The subscription's relative day counts refer to the day this copy was saved.
    local function noon(d) return os.time({year=d.year,month=d.month,day=d.day,hour=12}) end
    local today=noon(os.date("*t"));local saved=noon(os.date("*t",st.mtime))
    local age=math.max(0,math.floor((today-saved)/86400+0.5))
    if q.days_left then q.days_left=q.days_left-age end
    if q.reset then q.reset=q.reset>=age and q.reset-age or nil end
    if q.expire then
        local y,m,d=q.expire:match("^(%d%d%d%d)[-/](%d%d?)[-/](%d%d?)$")
        if y and tonumber(m)>=1 and tonumber(m)<=12 and tonumber(d)>=1 and tonumber(d)<=31 then
            local stamp=noon({year=tonumber(y),month=tonumber(m),day=tonumber(d)})
            if stamp and tonumber(os.date("%d",stamp))==tonumber(d) then q.days_left=math.floor((stamp-today)/86400+0.5) end
        end
    end
    q.ok=not not (q.remaining or q.total or q.expire or q.days_left or q.reset);return q
end

return {read=read}
