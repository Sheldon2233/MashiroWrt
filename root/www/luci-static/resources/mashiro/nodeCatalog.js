'use strict';
'require baseclass';

const rules=[
    ['HK','香港','Hong Kong|HKG|港島|港岛'],['TW','台湾','臺灣|台灣|Taiwan|Taipei|TPE|台北'],['JP','日本','Japan|Tokyo|Osaka|NRT|KIX|东京|大阪'],
    ['SG','新加坡','Singapore|SGP|SIN|狮城|獅城'],['US','美国','美國|United States|USA|Los Angeles|LAX|Seattle|纽约|洛杉矶'],
    ['MO','澳门','澳門|Macau|Macao'],['KR','韩国','韓國|South Korea|Korea|Seoul|ICN|首尔'],['CA','加拿大','Canada|Toronto|Vancouver'],
    ['GB','英国','英國|United Kingdom|Britain|UK|London|伦敦'],['DE','德国','德國|Germany|Frankfurt|法兰克福'],['FR','法国','法國|France|Paris|巴黎'],
    ['NL','荷兰','荷蘭|Netherlands|Amsterdam'],['SE','瑞典','Sweden'],['LT','立陶宛','Lithuania'],['BG','保加利亚','保加利亞|Bulgaria'],
    ['TR','土耳其','Turkey|Türkiye'],['TH','泰国','泰國|Thailand|Bangkok'],['ID','印度尼西亚','印度尼西亞|印尼|Indonesia'],['IN','印度','India|Mumbai'],['VN','越南','Vietnam|Viet Nam'],
    ['MY','马来西亚','馬來西亞|Malaysia'],['AU','澳大利亚','澳大利亞|澳洲|Australia|Sydney'],['NZ','新西兰','新西蘭|New Zealand'],
    ['PH','菲律宾','菲律賓|Philippines'],['RU','俄罗斯','俄羅斯|Russia'],
    ['CH','瑞士','Switzerland'],['FI','芬兰','芬蘭|Finland'],['NO','挪威','Norway'],['IT','意大利','義大利|Italy'],
    ['ES','西班牙','Spain'],['PL','波兰','波蘭|Poland'],['UA','乌克兰','烏克蘭|Ukraine'],['BR','巴西','Brazil'],
    ['AR','阿根廷','Argentina'],['MX','墨西哥','Mexico'],['AE','阿联酋','阿聯酋|United Arab Emirates|Dubai|迪拜'],['ZA','南非','South Africa']
];
const regionNames=new Map(rules.map(([code,label])=>[code,label]));
const regionMatchers=rules.map(([code,label,aliases])=>{
    const names=[label,...aliases.split('|'),code].sort((a,b)=>b.length-a.length);
    const pattern=names.map(n=>/[a-z]/i.test(n)?'(?:^|[^a-z])'+n+'(?=$|[^a-z])':n).join('|');
    return {label,re:new RegExp(pattern,'iu')};
});
const translated=typeof Intl.DisplayNames==='function'?new Intl.DisplayNames(['zh-CN'],{type:'region',fallback:'none'}):null;
const groupKinds=/^(?:select(?:or)?|url-?test|fallback|relay|load-?balance|smart)$/i;
const policyLabels=new Map([['DIRECT','直连'],['REJECT','拒绝'],['REJECT-DROP','丢弃'],['PASS','放行'],['PASS-RULE','规则'],['COMPATIBLE','兼容策略']]);
const builtin=/^(?:DIRECT|REJECT(?:-DROP)?|PASS(?:-RULE)?|COMPATIBLE|GLOBAL)$/;
function policyLabel(name){return policyLabels.get(name)||'';}
function isPolicy(name,info){return builtin.test(name)||groupKinds.test(info?.kind||'');}
function isNotice(name,info){
    if(groupKinds.test(info?.kind||'')||builtin.test(name))return false;
    const n=name.normalize('NFKC');
    return /(?:剩[余餘](?:可用)?流量|流量(?:剩[余餘]|[余餘][额額])|(?:下次|流量|套餐|周期).{0,6}重[置設设]|(?:套餐|[订訂][阅閱]|[账帳]号).{0,3}(?:到期|[过過]期|剩[余餘]天[数數])|到期(?:日[期]?|[时時][间間])?\s*[:：]?\s*\d|(?:超[过過]?|逾)\s*\d+\s*(?:个|個)?\s*[小時时].{0,12}(?:不通|更新)|(?:官[网網]|官方[网網]站|官方[连連][接結结]|[网網]址).*(?:https?:|www\.|[a-z0-9-]+\.[a-z]{2,})|(?:邀请|邀請).{0,12}(?:返利|返佣|折扣)|(?:traffic (?:left|remaining)|(?:plan |subscription )?expir(?:es|y)\s*[:\d]|reset (?:in|on)\s*\d))/iu.test(n)
        || /^(?:(?:官[网網]|官方[网網]站)(?:[链鏈连連][接結结]|地址|入口)?[：:\s]*|(?:https?:\/\/|www\.)\S+)$/i.test(n.trim());
}
function classify(name,info){
    const n=name.normalize('NFKC'),flag=n.match(/[\u{1f1e6}-\u{1f1ff}]{2}/u);
    let region='';
    if(flag){
        const code=Array.from(flag[0],c=>String.fromCharCode(c.codePointAt(0)-0x1f1e6+65)).join('');
        region=regionNames.get(code)||translated?.of(code)||'';
    }
    if(!region)region=regionMatchers.find(r=>r.re.test(n))?.label||'';
    const plans=[];
    if(groupKinds.test(info?.kind||'')||builtin.test(name))plans.push('策略');
    else {
        if(/(?:^|[^a-z])AI(?:$|[^a-z])|人工智能/i.test(n))plans.push('AI 专用');
        if(/高[级級]|[尊优優]享|premium/i.test(n))plans.push('高级线路');
        if(/家[宽寬]|住宅|residential/i.test(n))plans.push('家宽');
        if(/[专專][线線]|IEPL|IPLC/i.test(n))plans.push('专线');
        if(/直[连連]|直[链鏈]/.test(n))plans.push('直连');
        if(!region&&!plans.length)plans.push('其他线路');
    }
    return {region,plans};
}
function groupLabel(name){return name.replace(/\s+[-–—|·]\s*官方[网網]站\s*$/u,'').trim()||name;}
return baseclass.extend({isNotice,isPolicy,classify,groupLabel,policyLabel});
