/* Fausse box Internet (UPnP) partagée par test/upnp.js et test/upnphub.js : réponse SSDP (UDP) + description et commandes SOAP (HTTP), tout sur 127.0.0.1. */
const http=require('http'),dgram=require('dgram');
/* fausse box : o.ext = adresse publique, o.permanentOnly, o.conflict, o.noVerify, o.location = adresse annoncée en SSDP */
async function fakeBox(o={}){
  const box={map:new Map(),calls:[],o,adds:0};
  const web=http.createServer((q,r)=>{
    let b='';q.on('data',d=>b+=d);q.on('end',()=>{
      if(q.method==='GET'&&q.url==='/desc.xml'){
        const ctl=o.otherHost?'http://203.0.113.9/ctl':'/ctl/IPConn';
        return r.end('<?xml version="1.0"?><root xmlns="urn:schemas-upnp-org:device-1-0"><device><friendlyName>Box &amp; Test</friendlyName><deviceList><device><deviceList><device><serviceList>'
          +'<service><serviceType>urn:schemas-upnp-org:service:WANCommonInterfaceConfig:1</serviceType><controlURL>/ctl/Common</controlURL></service>'
          +'<service><serviceType>urn:schemas-upnp-org:service:WANIPConnection:1</serviceType><controlURL>'+ctl+'</controlURL></service>'
          +'</serviceList></device></deviceList></device></deviceList></device></root>')}
      const act=((q.headers.soapaction||'').replace(/"/g,'').split('#')[1])||'';
      const v=n=>{const m=new RegExp('<'+n+'>([^<]*)</'+n+'>').exec(b);return m?m[1]:''};
      box.calls.push(act);
      const fault=(c,d)=>{r.statusCode=500;r.end('<s:Envelope><s:Body><s:Fault><detail><UPnPError><errorCode>'+c+'</errorCode><errorDescription>'+d+'</errorDescription></UPnPError></detail></s:Fault></s:Body></s:Envelope>')};
      if(q.method!=='POST'||q.url!=='/ctl/IPConn')return fault(401,'Invalid Action');
      const key=v('NewExternalPort')+'/'+v('NewProtocol');
      if(act==='AddPortMapping'){
        if(o.conflict)return fault(718,'ConflictInMappingEntry');
        if(o.permanentOnly&&v('NewLeaseDuration')!=='0')return fault(725,'OnlyPermanentLeasesSupported');
        box.adds++;box.map.set(key,{client:v('NewInternalClient'),internal:v('NewInternalPort'),lease:+v('NewLeaseDuration'),desc:v('NewPortMappingDescription')});
        return r.end('<s:Envelope><s:Body><u:AddPortMappingResponse/></s:Body></s:Envelope>')}
      if(act==='GetSpecificPortMappingEntry'){
        if(o.noVerify)return fault(401,'Invalid Action');
        const m=box.map.get(key);if(!m)return fault(714,'NoSuchEntryInArray');
        return r.end('<s:Envelope><s:Body><u:R><NewInternalPort>'+m.internal+'</NewInternalPort><NewInternalClient>'+m.client+'</NewInternalClient></u:R></s:Body></s:Envelope>')}
      if(act==='GetExternalIPAddress')return r.end('<s:Envelope><s:Body><u:R><NewExternalIPAddress>'+(o.ext||'203.0.113.7')+'</NewExternalIPAddress></u:R></s:Body></s:Envelope>');
      if(act==='DeletePortMapping'){box.map.delete(key);return r.end('<s:Envelope><s:Body><u:R/></s:Body></s:Envelope>')}
      fault(401,'Invalid Action')})});
  await new Promise(r=>web.listen(0,'127.0.0.1',r));
  const wp=web.address().port,udp=dgram.createSocket('udp4');
  udp.on('message',(m,ri)=>{if(/M-SEARCH/.test(m.toString())&&!o.silent)udp.send(Buffer.from('HTTP/1.1 200 OK\r\nCACHE-CONTROL: max-age=120\r\nLOCATION: '+(o.location||'http://127.0.0.1:'+wp+'/desc.xml')+'\r\nST: urn:schemas-upnp-org:device:InternetGatewayDevice:1\r\n\r\n'),ri.port,ri.address)});
  await new Promise(r=>udp.bind(0,'127.0.0.1',r));
  box.ssdp={host:'127.0.0.1',port:udp.address().port};
  box.close=()=>{web.close();web.closeAllConnections&&web.closeAllConnections();udp.close()};
  return box;
}
module.exports={fakeBox};
