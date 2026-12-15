// Reads the installed or staged OpenClash editor JS from stdin. The fake XHR
// transport records native actions. No browser or network connection is used.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const script = fs.readFileSync(0, 'utf8');

function simulate(editing, refresh) {
    const calls = [];
    const fields = new Map();
    function field(id) {
        if (!fields.has(id)) {
            fields.set(id, { value: '', checked: false, dataset: {},
                classList: { add() {}, remove() {}, toggle() {} } });
        }
        return fields.get(id);
    }
    field('subscribe-url-input').value = 'https://fixture.invalid/subscription';
    field('config-filename-input').value = 'fixture';
    field('subscribe-ua-input').value = 'clash';

    const context = { document: { readyState: 'loading', addEventListener() {}, getElementById: field },
        window: {}, setTimeout(fn) { if (typeof fn === 'function') fn(); },
        XHR: { get(path, params, reply) {
            const action = ['add_age_config', 'add_subscription', 'update_config'].find(k => path.includes(k));
            assert.ok(action, 'unexpected native action');
            calls.push(action);
            if (action === 'update_config') assert.equal(params.intent, 'refresh_subscription');
            if (action === 'add_subscription') {
                assert.equal(params.name, 'fixture');
                assert.equal(params.auto_update, '0');
            }
            reply({status:200}, {status:'success'});
        } }
    };
    vm.runInNewContext(script, context);
    const editor = context.ConfigUploader;
    Object.assign(editor, { isProcessing:false, isEditMode:editing, currentMode:'subscribe',
        setFilenameError() {}, validateSubscribeUrl:()=>({state:'ok'}), collectHeaders:()=>'',
        hide() {}, whenStreamSettled() {}, handleError(message) { throw new Error(message); } });
    Object.assign(context.SubPanel, { clearError() {}, setView() {}, resetStage() {}, startTimer() {},
        stopTimer() {}, startStream(_host, _job, ready) {ready();} });
    editor.processSubscription(refresh);
    assert.deepEqual(calls, refresh
        ? ['add_age_config','add_subscription','update_config']
        : ['add_age_config','add_subscription']);
}

for (const editing of [true, false]) {
    simulate(editing, undefined);
    simulate(editing, true);
}
console.log('Native editor, add and edit: Save made zero download calls; Save and Refresh made one explicit download call.');
