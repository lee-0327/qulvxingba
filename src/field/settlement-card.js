/* Export an intentionally small allowlist. Never pass expenses, uploaded photos, notes or a user cover to the renderer. */
(() => {
  "use strict";
  const width=1080, edge=70, maxHeight=7200;
  const paper="#fffdf6", pine="#164b3d", dark="#122f27", muted="#51685d", brick="#9d4027";
  const font = (size,weight=500)=>`${weight} ${size}px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif`;
  function summaryData(trip,summary,ctx) {
    const names = new Map(trip.members.map(m=>[m.id,["我","你","本人","自己"].includes(m.name)?`成员「${m.name}」`:m.name]));
    return {name:trip.name, date:ctx.today().replaceAll("-","."), count:trip.payments?.length||0,
      due:ctx.money(summary.transfers.reduce((a,t)=>a+t.amountCents,0)),
      lines:summary.transfers.map(t => ({sender:names.get(t.fromId),receiver:names.get(t.toId),amount:ctx.money(t.amountCents)}))};
  }
  async function draw(data,source) {
    const canvas=document.createElement("canvas");
    canvas.width=width;
    const c=canvas.getContext("2d",{alpha:false});
    if (!c) throw Error("canvas");
    function wrap(value,size,max) {
      c.font=font(size,680);
      const lines=[];
      let row="";
      for(const ch of value) {
        if (row && c.measureText(row+ch).width>max) {lines.push(row);row="";}
        row+=ch;
      }
      lines.push(row);
      return lines;
    }
    const headings=wrap(data.name,73,width-2*edge);
    const top=112+headings.length*90+55;
    const rows=data.lines.map(row=>{
      const a=wrap(row.sender,42,235);
      const b=wrap(row.receiver,42,235);
      return {...row,a,b,height:Math.max(a.length,b.length)*56+90};
    });
    const first=top+355;
    const height=first+rows.reduce((s,t)=>s+t.height,0)+254;
    if(height>maxHeight) throw Error("length");
    canvas.height=height;
    function rect(x,y,w,h,fill,radius=0) {
      c.beginPath();
      if(radius && c.roundRect) c.roundRect(x,y,w,h,radius);
      else c.rect(x,y,w,h);
      c.fillStyle=fill;c.fill();
    }
    function circle(x,y,r,fill) {
      c.beginPath();c.arc(x,y,r,0,2*Math.PI);c.fillStyle=fill;c.fill();
    }
    function text(value,x,y,size,color=dark,weight=500,align="left",max=width-edge*2) {
      c.textBaseline="middle";c.textAlign=align;c.font=font(size,weight);c.fillStyle=color;
      c.fillText(value,x,y,max);
    }
    function rule(y,dash=false) {
      c.beginPath();c.setLineDash(dash?[11,11]:[]);c.lineWidth=2;c.strokeStyle="#cbd8cd";c.moveTo(edge,y);c.lineTo(width-edge,y);c.stroke();c.setLineDash([]);
    }
    rect(0,0,width,height,paper);
    rect(0,0,width,top,"#e9f2e7");
    if(/^data:image\/webp;base64,|^assets\/trip-cover\.[a-f0-9]+\.webp$/.test(source)) {
      const image=new Image();image.src=source;
      try {
        await image.decode();
        const scale=Math.max(width/image.naturalWidth,top/image.naturalHeight);
        const w=image.naturalWidth*scale, h=image.naturalHeight*scale;
        c.save();c.beginPath();c.rect(0,0,width,top);c.clip();
        c.drawImage(image,width-w,(top-h)*.62,w,h);c.restore();
        const wash=c.createLinearGradient(0,0,width,0);
        wash.addColorStop(0,"#f5f4e9f9");wash.addColorStop(.48,"#f5f4e9d5");wash.addColorStop(1,"#f5f4e975");
        rect(0,0,width,top,wash);
      } catch { /* The flat header is also readable without the built-in artwork. */ }
    }
    rect(edge,44,62,62,pine,16);
    text("旅",edge+31,76,37,paper,650,"center");
    text("去旅行吧   /   AA 结算",edge+83,78,36,pine,650);
    text(data.date,width-edge,78,33,pine,620,"right");
    headings.forEach((s,i)=>text(s,edge,165+90*i,73,dark,700));
    rect(0,top,width,228,pine);
    text(rows.length?"还需转账":"当前已结清",edge,top+62,36,"#d1e4d3",550);
    text(data.due,edge,top+149,81,paper,700,"left",700);
    text(`共 ${rows.length} 笔`,width-edge,top+150,40,"#ffdfa5",650,"right");
    if(rows.length) {
      text("转出人",edge,first-55,32,muted);
      text("收款人",edge+356,first-55,32,muted);
      text("金额（元）",width-edge,first-55,32,muted,520,"right");
    } else text("截至生成时，大家无需再转账。",edge,first-53,38,pine,650);
    let y=first;
    for(const row of rows) {
      rule(y);
      const mid=y+row.height/2;
      const names=(lines,x)=>lines.forEach((s,i)=>text(s,x,mid+(i-(lines.length-1)/2)*56,42,dark,680,"left",235));
      names(row.a,edge);
      names(row.b,edge+356);
      const x=edge+282;
      c.beginPath();c.strokeStyle=brick;c.lineWidth=4;c.lineCap="round";c.moveTo(x-28,mid);c.lineTo(x+27,mid);
      c.lineTo(x+14,mid-13);c.moveTo(x+27,mid);c.lineTo(x+14,mid+13);c.stroke();
      text(row.amount,width-edge,mid,52,pine,710,"right",326);
      y+=row.height;
    }
    rule(y,true);
    circle(edge+9,y+65,8,brick);
    text(data.count ? `已扣除 ${data.count} 笔已登记的转账` : "按实际分摊与垫付款抵扣",edge+32,y+65,35,pine,600);
    text("仅供同行人核对，转账前请确认最新账单。",edge,y+126,33,muted);
    text("本图仅显示转账建议，不作为付款凭证。",edge,y+182,31,muted);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
    if(!blob) throw Error("encode");
    return blob;
  }

  let epoch=0, url;
  function clear() {
    epoch++;
    const dialog=document.getElementById("settlement-sheet");
    if (!dialog.querySelector("#settlement-preview")) return;
    dialog.querySelector("#settlement-preview").remove();
    dialog.querySelector(".card-actions")?.remove();
    dialog.querySelector("#settlement-heading").textContent="查看结算";
    dialog.querySelector("#settlement-body").hidden=false;
    dialog.querySelector(".sheet-actions").hidden=false;
    if (url) {const old=url;setTimeout(()=>URL.revokeObjectURL(old),60000);url=undefined;}
  }
  function attach(body,trip,summary,ctx) {
    clear();
    const sheet=body.closest("dialog");
    const bar=sheet.querySelector(".sheet-actions");
    let button=bar.querySelector("#open-transfer-card");
    if(!button) {
      button=document.createElement("button");
      button.id="open-transfer-card";
      button.type="button";button.className="button tonal";button.textContent="结算图";
      bar.querySelector("#export-settlement").before(button);
      sheet.addEventListener("close",()=>{if(!sheet.open)clear();});
    }
    button.disabled=!trip.expenses.length && !trip.payments?.length;
    button.onclick=async ()=>{
      if (sheet.querySelector("#settlement-preview")) return;
      const snapshot=summaryData(trip,summary,ctx);
      const token=++epoch;
      const scroll=sheet.scrollTop;
      const section=document.createElement("section");
      section.id="settlement-preview";
      section.innerHTML='<p class="hint" role="status">正在生成结算图…</p><img alt="供同行人核对的剩余转账清单" hidden>';
      sheet.querySelector("#settlement-notice").hidden=true;
      body.hidden=bar.hidden=true;
      body.after(section);
      const actions=document.createElement("div");
      actions.className="sheet-actions card-actions";
      actions.innerHTML='<button type="button" class="button quiet">返回结算</button><button type="button" class="button primary" disabled>保存图片</button>';
      bar.after(actions);
      sheet.querySelector("#settlement-heading").textContent="结算图预览";
      sheet.scrollTop=0;
      const back=actions.firstElementChild;
      back.onclick=()=>{clear();sheet.scrollTop=scroll;button.focus({preventScroll:true});};
      back.focus({preventScroll:true});
      const hint=section.querySelector("p");
      try {
        const blob=await draw(snapshot,ctx.coverSource);
        if(token!==epoch || !sheet.open) return;
        url=URL.createObjectURL(blob);
        const img=section.querySelector("img");
        img.src=url;img.hidden=false;
        hint.textContent="只列剩余转账，不附消费明细和凭证。可长按图片保存。";
        const save=actions.lastElementChild;
        save.disabled=false;
        save.onclick=()=>{
          const a=document.createElement("a");
          a.href=url;
          a.download=snapshot.name.replace(/[\\/:*?"<>|]/g,"_")+"-剩余结算.png";
          document.body.append(a);a.click();a.remove();
        };
      }catch(error){
        hint.textContent = error.message==="length" ? "转账记录太多，一张图放不下。请返回结算复制文字或导出 Excel。" : "暂时无法生成图片，请返回结算复制文字或导出 Excel。";
      }
    };
  }
  globalThis.TripSettlementCard=Object.freeze({attach});
})();
