'use strict';
import { open, readfile, stat } from 'fs';

const cache='/tmp/mashiro-lite', source='/usr/share/mashiro-glass/lite.html';

function allowed() {
	return ctx.authsession && ubus.call('session','access',{
		ubus_rpc_session:ctx.authsession, scope:'ubus', object:'mashiro.dashboard', function:'snapshot'
	})?.access == true;
}

function deny(){
	http.status(403,'Forbidden');http.header('Cache-Control','no-store');
}

function matched(tag) {
	for (let raw in split(http.getenv('HTTP_IF_NONE_MATCH') || '', ',')) {
		let value=trim(raw);
		if (value=='*' || replace(value,/^W\//,'')==tag) return true;
	}
	return false;
}

function acceptsGzip() {
	for (let raw in split(http.getenv('HTTP_ACCEPT_ENCODING') || '', ',')) {
		let fields=split(lc(trim(raw)),';');
		if (trim(fields[0])!='gzip') continue;
		for (let param in slice(fields,1)) {
			let q=match(trim(param),/^q\s*=\s*([0-9.]+)$/);
			if (q && +q[1]<=0) return false;
		}
		return true;
	}
	return false;
}

function page() {
	if (!allowed()) { deny(); return; }
	http.prepare_content('text/html; charset=utf-8');
	// This HTML has no session identifier or readings. A short, private browser
	// cache permits repeat navigation without downloading the shell again.
	http.header('Cache-Control','private, max-age=60, must-revalidate');
	http.header('Vary','Cookie, Accept-Encoding');
	let gzip=acceptsGzip(), body;
	for (let attempt=0; attempt<2; attempt++) {
		let id=trim(readfile(cache+'/version') || '');
		if (!match(id,/^[0-9a-f]{16}$/)) break;
		let f=open(cache+'/'+id+(gzip?'.gz':'.html'),'r');
		if (!f) continue;
		let tag='"lite-'+id+(gzip?'-gz':'')+'"';
		if (matched(tag)) {f.close();http.header('ETag',tag);http.status(304,'Not Modified');return;}
		body=f.read('all');f.close();
		if (body!=null) {
			http.header('ETag',tag);
			if (gzip) http.header('Content-Encoding','gzip');
			break;
		}
	}
	if (body==null) body=readfile(source);
	if (body==null) {http.status(503,'Service Unavailable'); return;}
	http.write(body);
}

function sample() {
	if (!allowed()) { deny();return; }
	http.prepare_content('application/json; charset=utf-8');
	http.header('Cache-Control','private, no-store');
	http.header('Vary','Cookie');
	// The recorder atomically replaces this file. Stat and read the same
	// descriptor so an ETag never describes a different generation of data.
	let f=open('/tmp/mashiro-telemetry/snapshot.json','r');
	let s=f ? stat('/proc/self/fd/'+f.fileno()) : null;
	if (!s || s.type!='file' || s.size<=0 || s.size>262144 || time()-s.mtime>45) {
		f?.close();http.status(503,'Waiting for telemetry');http.write('{"waiting":true}');return;
	}
	let tag=sprintf('"sample-%x-%x-%x"',s.inode,s.mtime,s.size);
	http.header('ETag',tag);
	if (matched(tag)) {f.close();http.status(304,'Not Modified');return;}
	// Stock uHTTPd does not forward If-None-Match to every CGI handler.
	// The viewer echoes its in-memory revision as a second validator.
	if (http.formvalue('since') == tag) {f.close();http.status(204,'No Content');return;}
	let body=f.read('all');f.close();
	if (length(body)!=s.size) {http.status(503,'Waiting for telemetry');http.write('{"waiting":true}');return;}
	http.write(body);
}

return { page, sample };
