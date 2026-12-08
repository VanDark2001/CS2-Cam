"use strict";
{
 const id='csdemo-throttled-spec-lock';
 if(globalThis[id]!==undefined){globalThis[id].unregister();delete globalThis[id];}
 let idx=null,last=0;
 const command=new AdvancedfxConCommand(args=>{
  const value=args.argC()>=2?String(args.argV(1)):'';
  if(value==='0'){idx=null;return;}
  if(value){idx=value;return;}
  mirv.message(`throttled spec lock: ${idx===null?'none':idx}\n`);
 });
 mirv.events.clientFrameStageNotify.on(id,e=>{
  if(!e.isBefore&&idx!==null&&Date.now()-last>=500){mirv.exec(`spec_player "${String(idx).replace(/"/g,'')}"`);last=Date.now();}
 });
 globalThis[id]=command;command.register('mirv_script_spec_lock','');
}
