const net=require('net'),fs=require('fs');let n=0;
net.createServer(s=>{let data=false,buf='';const w=x=>s.write(x+'\r\n');w('220 sink');
s.on('data',d=>{buf+=d;let i;while((i=buf.indexOf('\r\n'))>=0){const l=buf.slice(0,i);buf=buf.slice(i+2);
 if(data){if(l==='.'){data=false;n++;fs.appendFileSync((process.env.MAIL_LOG||'mail.log'),'---MSG '+n+'\n');w('250 ok')}else fs.appendFileSync((process.env.MAIL_LOG||'mail.log'),l+'\n');continue}
 const c=l.slice(0,4).toUpperCase();if(c==='EHLO'){w('250-sink');w('250 OK')}else if(c==='DATA'){data=true;w('354 go')}else if(c==='QUIT'){w('221 bye');s.end()}else w('250 ok')}})}).listen(+process.env.SINK_PORT||2525,()=>console.log('smtp sink'));
