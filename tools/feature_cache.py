HELPER = '''
// Mashiro: these probes describe installed executables, independently of a
// LuCI session. Runtime flags (kernel modules, IPv6 etc.) stay in getFeatures.
function softwareStamp() {
	let stamp = [ 'v1' ];
	for (let path in [
		'/lib/apk/db/installed', '/usr/lib/opkg/status', '/etc/openwrt_release',
		'/bin/opkg', '/usr/bin/apk', '/sbin/netifd', '/usr/sbin/hostapd',
		'/usr/sbin/hostapd_cli', '/usr/sbin/wpa_supplicant', '/usr/sbin/wpa_cli',
		'/usr/sbin/dnsmasq', '/usr/sbin/odhcpd', '/usr/sbin/ipset', '/sbin/ipset',
		'/usr/bin/ipset', '/bin/ipset'
	]) {
		let s = stat(path);
		push(stamp, s ? join(':',[s.dev,s.inode,s.size,s.mtime,s.ctime,s.mode]) : '-');
	}
	return join('/',stamp);
}

function cachedSoftwareFeatures(probe) {
	const path = '/etc/mashiro-glass/luci-software-capabilities.json';
	let signature = softwareStamp();
	function cached() {
		let raw = readfile(path);
		if (raw) try {
			let saved = json(raw);
			if (saved?.signature == signature && type(saved?.features) == 'object'
					&& type(saved.features.netifd_vrf) == 'bool') return saved.features;
		} catch (_) {}
		return null;
	}
	let features = cached();
	if (features) return features;
	let lock = open(path + '.lock', 'a', 0600);
	if (!lock || !lock.lock('x')) { lock?.close(); return probe(); }
	features = cached();
	if (!features) {
		try {
			features = probe();
			if (signature == softwareStamp()) {
				let f = open(path + '.next', 'w', 0600);
				if (f) {
					let body = sprintf('%J', {signature: signature, features: features});
					let written = f.write(body);
					let closed = f.close();
					if (written == length(body) && closed) rename(path + '.next', path);
					else unlink(path + '.next');
				}
			}
		} catch (err) { lock.close(); die(err); }
	}
	lock.close();
	return features;
}
'''

def once(s, a, b):
    if s.count(a)!=1:
        raise ValueError("Installed LuCI feature probe differs from this release")
    return s.replace(a,b,1)

def patched(original):
    src=once(original,"import { stdin, access,", "import { stat, rename, unlink, stdin, access,")
    src=once(src,"const methods = {", HELPER+"\nconst methods = {")
    # On APK v3, 'apk list -I' may load all repository indexes even for an
    # already installed package. Only the installed netifd version is wanted.
    src=once(src,'\tlet version = "";','''	let version = "";
	if (!access('/bin/opkg') && access('/usr/bin/apk')) {
		let db = open('/lib/apk/db/installed','r'), found = false;
		if (db) {
			for (let row = db.read('line'); length(row); row = db.read('line')) {
				if (substr(row,0,2) == 'P:') found = trim(substr(row,2)) == pkg;
				else if (found && substr(row,0,2) == 'V:') {
					let value = trim(substr(row,2));
					if (length(value)) { db.close(); return value; }
				}
				else if (row == '\\n') found = false;
			}
			db.close();
		}
	}''')
    a=src.index('\t\t\tconst wifi_features',src.index('\tgetFeatures:'))
    b=src.index('\t\t\treturn result;',a)
    native=src[a:b].rstrip()
    indent='\n'.join('\t'+line if line.strip() else '' for line in native.splitlines())
    return (src[:a]+'''			const compiled = cachedSoftwareFeatures(function() {
				let result = {};
'''+indent+'''
				return result;
			});
			for (let key in compiled) result[key] = compiled[key];
'''+src[b:]).encode()

