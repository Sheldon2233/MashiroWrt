# Generate a private, bounded cache of display-only node fields.
# The YAML itself and all authentication/handshake credentials stay out of the result.
base = '/etc/openclash'
cfg = ARGV.fetch(0)
root = '/tmp/mashiro-telemetry'
exit 1 unless File.directory?(root) && !File.symlink?(root)
exit 1 unless File.dirname(cfg) == File.join(base, 'config') && File.file?(cfg) && !File.symlink?(cfg)
cache = File.join(root, 'node-info.tsv')
stamp = File.stat(cfg)
if File.file?(cache)
  header = File.open(cache, 'rb') { |f| f.gets(768) }
  path, mtime, size, made = header.to_s.chomp.split("\t")
  exit 0 if path == cfg && mtime.to_i == stamp.mtime.to_i && size.to_i == stamp.size && (0..119).cover?(Time.now.to_i - made.to_i)
end
# Parsing is opportunistic. Node selection and delay tests also work without these display fields.
available = File.read('/proc/meminfo')[/^MemAvailable:\s+(\d+)/, 1]
exit 1 if available && available.to_i < 131072
soft, hard = Process.getrlimit(:AS)
# Ruby on this arm64 build reserves virtual address space before loading YAML.
# Limit new mappings relative to that baseline.
vm_kib = File.read('/proc/self/status')[/^VmSize:\s+(\d+)/, 1]
exit 1 unless vm_kib
ceiling = vm_kib.to_i * 1024 + 64 * 1024 * 1024
Process.setrlimit(:AS, [soft, ceiling].min, hard)
require 'yaml'
def clean(s, max)
  return '' unless s.is_a?(String) && s.bytesize <= max && !s.match?(/[[:cntrl:]]/)
  s
end
def endpoint(s)
  s = clean(s, 253)
  s.match?(/\A[[:alnum:]\[\].:%_-]+\z/) ? s : ''
end
def read_yaml(path, budget)
  path = File.realpath(path)
  return nil unless path.start_with?('/etc/openclash/', '/tmp/etc/openclash/')
  size = File.size(path)
  return nil unless File.file?(path) && size > 0 && size <= 4194304 && size <= budget[0]
  budget[0] -= size
  doc = YAML.safe_load_file(path, aliases: true)
  doc.is_a?(Hash) ? doc : nil
rescue StandardError
  nil
end
budget = [8388608]
doc = read_yaml(cfg, budget)
exit 1 unless doc
temp = cache + ".#{Process.pid}"
File.umask(0077)
seen = {}
begin
  File.open(temp, 'wb') do |out|
    out.puts [cfg, stamp.mtime.to_i, stamp.size, Time.now.to_i].join("\t")
    emit = lambda do |n, provider, group|
      next unless n.is_a?(Hash) && n['name'].is_a?(String)
      name = clean(n['name'], 256)
      next if name.empty? || seen[name] || seen.size >= 10000 || out.pos >= 2095500
      kind = clean(n['type'], 24).upcase
      net = clean(n['network'], 20)
      net = 'tcp' if net.empty? && %w[VLESS VMESS TROJAN].include?(kind)
      tls = if n['reality-opts'].is_a?(Hash) && !n['reality-opts'].empty?
              'REALITY'
            elsif n['tls'] == true || %w[TROJAN HYSTERIA HYSTERIA2 TUIC].include?(kind)
              'TLS'
            elsif n['tls'] == false
              '无'
            else
              ''
            end
      value = n['port']
      port = value.is_a?(Integer) ? value : (clean(value, 5).match?(/\A\d+\z/) ? value.to_i : 0)
      host = group ? '' : endpoint(n['server'])
      source = clean(provider, 96)
      source = '' if source.match?(/[\/?#@]/)
      choice = n['ip-version'].to_s.downcase
      preference = %w[dual ipv4 ipv6 ipv4-prefer ipv6-prefer].include?(choice) ? choice : ''
      out.puts [name,kind,host,(!group && port.between?(1,65535) ? port : ''),net.upcase,tls,source,preference].join("\t")
      seen[name]=true
    end
    source = File.basename(cfg).sub(/\.ya?ml\z/i,'')
    runtime = read_yaml(File.join(base, File.basename(cfg)), budget) || doc
    Array(runtime['proxies']).each { |n| emit.call(n,source,false) }
    Array(runtime['proxy-groups']).each { |n| emit.call(n,source,true) }
    providers = runtime['proxy-providers']
    if providers.is_a?(Hash)
      providers.first(32).each do |key,spec|
        next unless spec.is_a?(Hash)
        override = spec['override'].is_a?(Hash) ? spec['override'] : {}
        prefix = clean(override['additional-prefix'],128)
        suffix = clean(override['additional-suffix'],128)
        provider_row = lambda do |n|
          next unless n.is_a?(Hash) && n['name'].is_a?(String)
          emit.call(n.merge('name' => prefix + n['name'] + suffix), key, false)
        end
        path = spec['path']
        if path.is_a?(String) && !path.empty? && !path.include?("\0") && !path.split('/').include?('..')
          next if path.start_with?('/') && !path.start_with?('/etc/openclash/','/tmp/etc/openclash/')
          candidates = path.start_with?('/') ? [path] : [File.join(base,path),File.join('/tmp/etc/openclash',path)]
          provider_doc = candidates.lazy.map { |f| read_yaml(f,budget) }.find { |v| v }
          Array(provider_doc && provider_doc['proxies']).each(&provider_row)
        end
        Array(spec['payload']).each(&provider_row) if spec['type'] == 'inline'
      end
    end
  end
  File.rename(temp, cache)
ensure
  File.unlink(temp) if File.exist?(temp)
end

