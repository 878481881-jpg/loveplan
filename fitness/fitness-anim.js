// 骨骼动画引擎、90项动作渲染器与按需帧循环
const animStates={};
let animLoopStarted=false;
let modalAnimExId='';
let isAnimModalOpen=false;
let animSpeedFactor=1.0;
let tempoVoiceEnabled=false;
let lastPhaseIdx=-1;
let sharedAudioCtx=null;

function playTone(freq=660,duration=0.12,gainVal=0.1) {
try {
const AudioCtx=window.AudioContext||window.webkitAudioContext;
if (!AudioCtx) return;
if (!sharedAudioCtx) sharedAudioCtx=new AudioCtx();
if (sharedAudioCtx.state==='suspended') sharedAudioCtx.resume();
const osc=sharedAudioCtx.createOscillator();
const gain=sharedAudioCtx.createGain();
osc.type='sine';
osc.frequency.value=freq;
gain.gain.setValueAtTime(gainVal,sharedAudioCtx.currentTime);
gain.gain.exponentialRampToValueAtTime(0.001,sharedAudioCtx.currentTime + duration);
osc.connect(gain);
gain.connect(sharedAudioCtx.destination);
osc.start(sharedAudioCtx.currentTime);
osc.stop(sharedAudioCtx.currentTime + duration);
} catch (e) {}
}
function toggleAnimSpeed() {
animSpeedFactor=(animSpeedFactor===1.0) ?0.5:1.0;
['animSpeedBtn','modalSpeedBtn'].forEach(id=>{
const b=document.getElementById(id);
if (!b) return;
b.innerText=animSpeedFactor===0.5 ?'速度：0.5x 慢放':'速度：1.0x 正常';
b.className=animSpeedFactor===0.5
?'py-1 rounded-lg bg-blue-600 text-white text-[10px] font-bold border border-blue-600'
:'py-1 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-bold border border-slate-200';
});
}
function toggleTempoVoice() {
tempoVoiceEnabled=!tempoVoiceEnabled;
['tempoVoiceBtn','modalVoiceBtn'].forEach(id=>{
const b=document.getElementById(id);
if (!b) return;
b.innerText=tempoVoiceEnabled ?'节拍音：开启中':'节拍音：已关闭';
b.className=tempoVoiceEnabled
?'py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold border border-emerald-600'
:'py-1 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-bold border border-slate-200';
});
if (tempoVoiceEnabled) {
playTone(784,0.1,0.08);
showToast('已开启节拍音：向心高音·顶峰双音·离心低音引导');
}
}
function setAnimStep(mode) {
const ex=getCurrentEx();
if (!ex) return;
animStates[ex.id]={mode};
['loop',0,1,2,3].forEach(m=>{
const b=document.getElementById(`stepBtn_${m}`);
if (!b) return;
b.className=(m===mode)
?'py-1 rounded-lg text-[11px] font-bold bg-slate-900 text-white'
:'py-1 rounded-lg text-[11px] font-medium bg-slate-100 text-slate-600';
});
const canvas=document.getElementById('active_anim_canvas');
if (canvas) drawStage(canvas,ex,performance.now());
syncAnimationLoopState();
}

function lerp(a,b,t) {return a + (b - a) * t;}
function getCycleMetrics(exId,nowMs) {
const st=animStates[exId]||{mode:'loop'};
if (st.mode!=='loop') {
const idx=Number(st.mode);
const prog=[0.0,0.55,1.0,0.35][idx];
const titles=['1.准备姿势 · 吸气稳核心','2.向心发力 · 吐气驱动','3.顶峰收缩 · 挤压1秒','4.离心回放 · 慢吸3秒'];
const breath=['吸气预紧核心','吐气发力收缩','屏气顶峰挤压','慢速吸气回放'];
return {p:prog,phaseIdx:idx,title:titles[idx],breath:breath[idx]};
}
const scaledNow=(nowMs||0) * animSpeedFactor;
const period=4400;
const t=(scaledNow % period) / period;
let phaseIdx=0,p=0,title='',breath='';
if (t<0.16) {
phaseIdx=0;p=0.0;title='1.准备姿势 · 吸气稳核心';breath='吸气预紧';
} else if (t<0.45) {
phaseIdx=1;
const u=(t - 0.16) / 0.29;
p=0.5 - 0.5 * Math.cos(u * Math.PI);
title='2.向心发力 · 吐气收缩';breath='吐气发力 (1.5s)';
} else if (t<0.60) {
phaseIdx=2;p=1.0;title='3.顶峰收缩 · 停顿挤压';breath='顶峰挤压 (1.0s)';
} else {
phaseIdx=3;
const u=(t - 0.60) / 0.40;
p=0.5 + 0.5 * Math.cos(u * Math.PI);
title='4.离心回放 · 慢吸控制';breath='慢吸回放 (2.5s)';
}
if (tempoVoiceEnabled&&(currentMainTab==='actions'||isAnimModalOpen)&&phaseIdx!==lastPhaseIdx) {
lastPhaseIdx=phaseIdx;
if (phaseIdx===1) playTone(660,0.09,0.08);
else if (phaseIdx===2) playTone(880,0.12,0.10);
else if (phaseIdx===3) playTone(440,0.10,0.07);
}
return {p,phaseIdx,title,breath};
}
function drawAnatomicalMuscleMap(ctx,W,H,animKey,p) {
const meta=MUSCLE_MAP_META[animKey]||{view:'front',primary:['chest_mid'],secondary:['delt_front'],pText:'目标主肌群',sText:'协同肌群'};
const panelW=98;
const px=W - panelW - 5;
const py=24;
const ph=H - 38;
const vScale=Math.min(1.0,ph / 138);
ctx.save();
ctx.fillStyle='rgba(15, 23, 42, 0.90)';
ctx.strokeStyle='#334155';
ctx.lineWidth=1;
ctx.beginPath();
ctx.roundRect ?ctx.roundRect(px,py,panelW,ph,8):ctx.rect(px,py,panelW,ph);
ctx.fill();
ctx.stroke();
ctx.font='bold 9px -apple-system, "PingFang SC", sans-serif';
ctx.fillStyle='#cbd5e1';
ctx.textAlign='center';
ctx.fillText(meta.view==='back' ?'背面肌群热力图':'正面肌群热力图',px + panelW * 0.5,py + 11);
const mcx=px + panelW * 0.5;
const mcy=py + 14;
function mPart(key,x,y,rx,ry,deg=0) {
const isPri=meta.primary.includes(key);
const isSec=meta.secondary.includes(key);
ctx.save();
ctx.translate(mcx + x * vScale,mcy + y * vScale);
ctx.rotate((deg * Math.PI) / 180);
ctx.beginPath();
ctx.ellipse(0,0,rx * vScale,ry * vScale,0,0,Math.PI * 2);
if (isPri) {
ctx.fillStyle=`rgba(244, 63, 94, ${0.55 + 0.42 * p})`;
ctx.strokeStyle='#fda4af';
ctx.lineWidth=1.1;
} else if (isSec) {
ctx.fillStyle=`rgba(245, 158, 11, ${0.45 + 0.35 * p})`;
ctx.strokeStyle='#fde68a';
ctx.lineWidth=0.9;
} else {
ctx.fillStyle='#1e293b';
ctx.strokeStyle='#475569';
ctx.lineWidth=0.7;
}
ctx.fill();
ctx.stroke();
ctx.restore();
}
ctx.beginPath();
ctx.arc(mcx,mcy + 8 * vScale,6 * vScale,0,Math.PI * 2);
ctx.fillStyle='#334155';
ctx.fill();
ctx.strokeStyle='#64748b';
ctx.lineWidth=0.8;
ctx.stroke();
if (meta.view==='front') {
mPart('chest_upper',-6.5,20,6.2,3.0,8);
mPart('chest_upper',6.5,20,6.2,3.0,-8);
mPart('chest_mid',-6.5,25,6.5,4.0,-4);
mPart('chest_mid',6.5,25,6.5,4.0,4);
mPart('chest_lower',-6.2,29,5.8,2.4,-10);
mPart('chest_lower',6.2,29,5.8,2.4,10);
mPart('delt_mid',-15.0,20,3.3,4.8,15);
mPart('delt_mid',15.0,20,3.3,4.8,-15);
mPart('delt_front',-13.0,21,3.0,4.2,10);
mPart('delt_front',13.0,21,3.0,4.2,-10);
mPart('biceps',-17.0,31,3.0,6.0,8);
mPart('biceps',17.0,31,3.0,6.0,-8);
mPart('forearms',-19.0,42,2.5,5.8,6);
mPart('forearms',19.0,42,2.5,5.8,-6);
mPart('abs',0,36,6.2,8.0,0);
mPart('obliques',-8.0,37,2.6,7.0,5);
mPart('obliques',8.0,37,2.6,7.0,-5);
mPart('glute_med',-10.0,48,2.6,4.6,-8);
mPart('glute_med',10.0,48,2.6,4.6,8);
mPart('adductors',-4.0,56,2.6,7.5,-4);
mPart('adductors',4.0,56,2.6,7.5,4);
mPart('quads',-8.0,59,4.5,11.0,3);
mPart('quads',8.0,59,4.5,11.0,-3);
mPart('calves',-8.0,78,3.2,8.8,0);
mPart('calves',8.0,78,3.2,8.8,0);
} else {
mPart('traps_mid',0,20,7.0,4.6,0);
mPart('traps_lower',0,28,5.2,5.0,0);
mPart('delt_mid',-15.0,20,3.3,4.5,15);
mPart('delt_mid',15.0,20,3.3,4.5,-15);
mPart('delt_rear',-12.8,21,3.3,4.0,20);
mPart('delt_rear',12.8,21,3.3,4.0,-20);
mPart('teres',-10.8,25,3.0,3.2,28);
mPart('teres',10.8,25,3.0,3.2,-28);
mPart('lats_upper',-8.8,30,4.5,6.0,16);
mPart('lats_upper',8.8,30,4.5,6.0,-16);
mPart('lats_lower',-7.0,36,4.2,6.0,10);
mPart('lats_lower',7.0,36,4.2,6.0,-10);
mPart('erectors',0,39,3.5,7.0,0);
mPart('triceps',-17.0,31,3.2,6.2,8);
mPart('triceps',17.0,31,3.2,6.2,-8);
mPart('forearms',-19.0,42,2.5,5.8,6);
mPart('forearms',19.0,42,2.5,5.8,-6);
mPart('glute_med',-9.2,47,3.5,4.0,-15);
mPart('glute_med',9.2,47,3.5,4.0,15);
mPart('glutes',-6.0,51,5.2,5.8,-5);
mPart('glutes',6.0,51,5.2,5.8,5);
mPart('hamstrings',-7.2,63,4.2,9.8,2);
mPart('hamstrings',7.2,63,4.2,9.8,-2);
mPart('calves',-7.5,78,3.5,8.8,0);
mPart('calves',7.5,78,3.5,8.8,0);
}
const legY=py + ph - 5;
ctx.fillStyle='#f43f5e';
ctx.fillRect(px + 5,legY - 7,5,5);
ctx.fillStyle='#fda4af';
ctx.font='bold 8px -apple-system, "PingFang SC", sans-serif';
ctx.textAlign='left';
ctx.fillText(meta.pText.slice(0,9),px + 13,legY - 2);
ctx.restore();
}
const ANIM_RENDERERS={
narrow_grip_pull_up:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
poly([[2.6,1.55],[2.6,7.9],[7.4,7.9],[7.4,1.55]],3.5,cEquip);
seg([3.0,7.6],[7.0,7.6],4.5,cBar);
seg([4.55,7.35],[4.55,7.75],4,'#fbbf24');
seg([5.45,7.35],[5.45,7.75],4,'#fbbf24');
const lift=lerp(0,1.95,p);
const hipY=3.25 + lift,shY=5.05 + lift,footY=1.65 + lift;
const elX=lerp(4.35,4.15,p),elY=lerp(6.35,4.85,p);
seg([5.0,7.6],[5.0,footY],2,'#10b981',true);
seg([4.85,footY],[4.85,hipY],5.5,cLimb);
seg([5.15,footY],[5.15,hipY],5.5,cLimb);
poly([[4.6,hipY],[5.4,hipY],[5.65,shY],[4.35,shY],[4.6,hipY]],7,cTorso);
glow(4.48,shY - 0.78,0.34,0.68,8);
glow(5.52,shY - 0.78,0.34,0.68,-8);
head([5.0,shY + 0.6],0.35,0);
poly([[4.35,shY],[elX,elY],[4.55,7.5]],5,cLimb);
poly([[5.65,shY],[10 - elX,elY],[5.45,7.5]],5,cLimb);
joint([elX,elY],0.11);joint([10 - elX,elY],0.11);
},
seated_shoulder_press:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([4.0,2.75],[6.0,2.75],5.5,cPad);
seg([5.0,1.55],[5.0,2.75],4,cEquip);
seg([4.75,2.75],[4.75,5.75],4,cPad);
const hipL=[4.55,2.9],hipR=[5.45,2.9];
const shL=[4.25,5.15],shR=[5.75,5.15];
const handY=lerp(5.55,7.45,p);
const handSpread=lerp(1.35,0.75,p);
const elSpread=lerp(1.25,0.92,p);
const elY=lerp(4.45,6.25,p);
const Lel=[5.0 - elSpread,elY],Rel=[5.0 + elSpread,elY];
const Lhd=[5.0 - handSpread,handY],Rhd=[5.0 + handSpread,handY];
seg([4.45,1.55],hipL,5.5,cLimb);
seg([5.55,1.55],hipR,5.5,cLimb);
poly([hipL,hipR,shR,shL,hipL],7.5,cTorso);
glow(4.18,5.25,0.38,0.32,-15);
glow(5.82,5.25,0.38,0.32,15);
head([5.0,5.92],0.35,0);
poly([shL,Lel,Lhd],5,cLimb);
poly([shR,Rel,Rhd],5,cLimb);
dumbbell(Lhd,0.42,false);
dumbbell(Rhd,0.42,false);
joint(shL,0.12);joint(shR,0.12);
joint(Lel,0.11);joint(Rel,0.11);
arrow([3.2,5.5],[3.5,7.2],'#38bdf8');
arrow([6.8,5.5],[6.5,7.2],'#38bdf8');
},
warmup_back_roll:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const s=lerp(-0.65,0.65,p);
joint([5.2,2.05],0.46,'#2563eb','#93c5fd');
label(5.2,1.25,'泡沫轴(胸椎段)','#93c5fd');
const foot=[2.4,1.55],knee=[3.4 + s * 0.4,2.85],hip=[4.4 + s,2.15],sh=[5.8 + s,2.65],hd=[6.45 + s,3.05];
seg(foot,knee,6,cLimb);
seg(knee,hip,7,cLimb);
seg(hip,sh,8.5,cTorso);
glow(5.2 + s * 0.7,2.55,0.65,0.28,16);
poly([sh,[6.05 + s,3.35],hd],4.5,cLimb);
head(hd,0.35,2);
joint(knee,0.11);joint(hip,0.12);joint(sh,0.12);
arrow([4.8,3.6],[5.8,3.6],'#38bdf8');
arrow([5.8,3.6],[4.8,3.6],'#38bdf8');
},
warmup_open_chest:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([2.2,1.6],[7.8,1.6],4,cPad);
poly([[3.2,1.8],[4.5,2.3],[4.9,2.2]],6.5,cBackLimb);
poly([[4.9,2.2],[5.1,4.7]],8.5,cTorso);
head([5.1,5.4],0.36,0);
seg([5.1,4.5],[3.1,4.2],4.5,cBackLimb);
const ang=(lerp(170,15,p) * Math.PI) / 180;
const hand=[5.1 + 2.1 * Math.cos(ang),4.5 + 1.35 * Math.sin(ang)];
const arcPts=[];
for (let a=15;a<=170;a +=15) {
const rA=(a * Math.PI) / 180;
arcPts.push([5.1 + 2.1 * Math.cos(rA),4.5 + 1.35 * Math.sin(rA)]);
}
poly(arcPts,1.8,'#38bdf8',true);
glow(5.1,4.35,0.52,0.36,0);
seg([5.1,4.5],hand,5,'#fbbf24');
joint([5.1,4.5],0.12);
joint(hand,0.11,'#fbbf24','#fff');
label(5.1,6.3,'骨盆锁死 · 胸椎旋转打开','#38bdf8');
},
warmup_armpit_press:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([2.0,1.6],[8.0,1.6],4,cPad);
const pr=lerp(0,0.16,p);
joint([5.3,2.02],0.42,'#ef4444','#fca5a5');
const foot=[2.5,1.8],knee=[3.6,2.1],hip=[4.4,2.2],sh=[5.4,2.55 - pr],hd=[5.9,3.15 - pr];
poly([foot,knee,hip],6.5,cLimb);
seg(hip,sh,8.5,cTorso);
poly([sh,[6.5,2.5 - pr],[7.4,2.65 - pr]],5,cLimb);
glow(5.3,2.48 - pr,0.48,0.34,15);
head(hd,0.35,0);
label(5.3,1.25,'腋下后侧(大圆肌/背阔肌)酸痛点静压','#fca5a5');
},
warmup_band_shoulder:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const hip=[5.0,3.8],sh=[5.0,5.6],hd=[5.0,6.35];
poly([[4.8,1.55],[4.9,2.7],hip],6.5,cLimb);
seg(hip,sh,8.5,cTorso);
head(hd,0.36,1);
const deg=lerp(-45,215,p);
const rad=(deg * Math.PI) / 180;
const hand=[sh[0] + 1.85 * Math.cos(rad),sh[1] + 1.85 * Math.sin(rad)];
const arcPts=[];
for (let d=-45;d<=215;d +=20) {
const r=(d * Math.PI) / 180;
arcPts.push([sh[0] + 1.85 * Math.cos(r),sh[1] + 1.85 * Math.sin(r)]);
}
poly(arcPts,1.6,'#38bdf8',true);
glow(sh[0],sh[1],0.42,0.38,0);
seg(sh,hand,5,cLimb);
seg([sh[0] - 0.4,sh[1] - 0.2],hand,3,'#10b981',true);
joint(sh,0.13);
joint(hand,0.11,'#10b981','#fff');
label(5.0,7.75,'双臂伸直不屈肘 · 前后绕肩激活肩袖','#34d399');
},
warmup_ytwl:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const hip=[5.0,3.4],shL=[4.3,5.4],shR=[5.7,5.4],hd=[5.0,6.25];
seg([4.6,1.55],[4.7,3.4],6,cLimb);
seg([5.4,1.55],[5.3,3.4],6,cLimb);
poly([[4.5,3.4],[5.5,3.4],shR,shL,[4.5,3.4]],7,cTorso);
head(hd,0.36,0);
glow(5.0,4.9,0.65,0.45,0);
let Lel,Lhd,Rel,Rhd,poseName;
if (p<0.25) {
poseName='当前姿态：Y字斜上举（激活下斜方肌）';
Lel=[3.6,6.1];Lhd=[3.0,6.85];
Rel=[6.4,6.1];Rhd=[7.0,6.85];
} else if (p<0.52) {
poseName='当前姿态：T字水平外展（激活中斜方/菱形肌）';
Lel=[3.3,5.4];Lhd=[2.4,5.4];
Rel=[6.7,5.4];Rhd=[7.6,5.4];
} else if (p<0.78) {
poseName='当前姿态：W字屈肘后缩（激活肩袖与下斜方）';
Lel=[3.7,4.4];Lhd=[2.9,5.6];
Rel=[6.3,4.4];Rhd=[7.1,5.6];
} else {
poseName='当前姿态：L字贴肋外旋（激活冈下肌/小圆肌）';
Lel=[4.15,4.2];Lhd=[3.0,4.2];
Rel=[5.85,4.2];Rhd=[7.0,4.2];
}
poly([shL,Lel,Lhd],5,cLimb);
poly([shR,Rel,Rhd],5,cLimb);
seg(Lhd,Rhd,2.5,'#10b981',true);
joint(shL,0.12);joint(shR,0.12);
joint(Lel,0.1);joint(Rel,0.1);
label(5.0,7.6,poseName,'#34d399');
},
warmup_calf_roll:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const s=lerp(-0.5,0.5,p);
joint([6.1,1.92],0.38,'#2563eb','#93c5fd');
const hip=[3.8 + s,2.15],sh=[3.3 + s,4.25],hd=[3.35 + s,4.95];
const knee=[5.1 + s,2.35],ankle=[6.8 + s,2.32],toe=[7.1 + s,2.75];
seg(sh,[2.5 + s,1.6],4.5,cLimb);
seg(hip,sh,8,cTorso);
poly([hip,knee,ankle,toe],6.5,cLimb);
glow(6.1,2.32,0.58,0.25,0);
head(hd,0.35,1);
joint(hip,0.12);joint(knee,0.11);joint(ankle,0.1);
label(6.1,1.25,'泡沫轴滚压小腿后侧(腓肠肌/比目鱼肌)','#93c5fd');
},
warmup_hip_mobility:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const flip=lerp(-1.0,1.0,p);
const hipL=[4.5,2.0],hipR=[5.5,2.0],sh=[5.0,4.5],hd=[5.0,5.25];
seg([5.0,2.0],sh,8.5,cTorso);
seg([4.4,4.2],[3.5,1.65],4,cBackLimb);
seg([5.6,4.2],[6.5,1.65],4,cBackLimb);
const kL=[4.2 + flip * 0.9,2.35 + (1 - Math.abs(flip)) * 0.85];
const fL=[3.5 + flip * 0.5,1.75];
const kR=[5.8 + flip * 0.9,2.35 + (1 - Math.abs(flip)) * 0.85];
const fR=[5.1 + flip * 0.5,1.75];
poly([hipL,kL,fL],6.5,cLimb);
poly([hipR,kR,fR],6.5,cLimb);
glow(4.5,2.15,0.42,0.32,0);
glow(5.5,2.15,0.42,0.32,0);
head(hd,0.36,0);
joint(kL,0.11);joint(kR,0.11);
label(5.0,6.3,'90/90 坐姿双膝动态翻转 · 打开髋关节囊','#38bdf8');
},
warmup_frog_pose:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([2.0,1.6],[8.0,1.6],4,cPad);
const hipX=lerp(4.7,3.85,p);
const hipY=lerp(2.55,3.55,p);
const sh=[6.1,2.95],el=[6.3,1.75],hand=[7.1,1.75],hd=[6.75,3.25];
const knee=[4.3,1.75],foot=[2.9,1.75];
poly([foot,knee,[hipX,hipY]],7,cLimb);
seg([hipX,hipY],sh,8.5,cTorso);
poly([sh,el,hand],5,cLimb);
glow((hipX + knee[0]) * 0.5,(hipY + knee[1]) * 0.5,0.55,0.32,-20);
head(hd,0.34,-2);
joint([hipX,hipY],0.13);joint(knee,0.12);
arrow([4.5,2.5],[3.7,3.7],'#38bdf8');
label(4.6,4.45,'俯身青蛙趴：向下沉髋拉开内收肌 → 臀向后上方顶起','#38bdf8');
},
pull_up:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
poly([[2.3,1.55],[2.3,7.9],[7.7,7.9],[7.7,1.55]],3.5,cEquip);
seg([2.7,7.6],[7.3,7.6],5,cBar);
const lift=lerp(0,1.95,p);
const hipY=3.25 + lift,shY=5.05 + lift,footY=1.65 + lift;
const elX=lerp(3.45,3.75,p),elY=lerp(6.35,5.15,p);
seg([5.0,7.6],[5.0,footY],2.2,'#10b981',true);
seg([4.85,footY],[4.85,hipY],5.5,cLimb);
seg([5.15,footY],[5.15,hipY],5.5,cLimb);
poly([[4.6,hipY],[5.4,hipY],[5.65,shY],[4.35,shY],[4.6,hipY]],7,cTorso);
glow(4.42,shY - 0.55,0.36,0.62,14);
glow(5.58,shY - 0.55,0.36,0.62,-14);
head([5.0,shY + 0.62],0.36,0);
poly([[4.35,shY],[elX,elY],[3.35,7.6]],5,cLimb);
poly([[5.65,shY],[10 - elX,elY],[6.65,7.6]],5,cLimb);
joint([3.35,7.6],0.11,'#fbbf24');joint([6.65,7.6],0.11,'#fbbf24');
joint([elX,elY],0.11);joint([10 - elX,elY],0.11);
},
chin_up:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
poly([[4.2,1.55],[4.2,7.9],[5.6,7.9]],3.5,cEquip);
barbellSide([5.0,7.55],0.16);
const lift=lerp(0,1.95,p);
const foot=[4.9,1.65 + lift],knee=[5.05,2.55 + lift],hip=[4.95,3.45 + lift];
const sh=[4.75,5.15 + lift],hd=[4.65,5.8 + lift];
const el=[lerp(4.95,5.15,p),lerp(6.35,5.25,p)];
poly([foot,knee,hip],6.5,cLimb);
seg(hip,sh,8.5,cTorso);
glow(4.65,sh[1] - 0.6,0.35,0.65,-8);
glow((sh[0] + el[0]) * 0.5,(sh[1] + el[1]) * 0.5,0.24,0.38,-20);
head(hd,0.36,1);
poly([sh,el,[5.0,7.55]],5.2,cLimb);
joint(sh,0.12);joint(el,0.11);
joint([5.0,7.55],0.12,'#fbbf24');
label(6.9,6.8,'反手与肩同宽 · 夹肘贴身迎胸','#38bdf8');
},
lat_pulldown:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
poly([[2.1,1.55],[2.1,8.2],[5.0,8.2]],3.5,cEquip);
seg([3.9,2.9],[6.1,2.9],5,cPad);
seg([4.2,3.55],[5.8,3.55],4,'#475569');
const barY=lerp(7.45,5.15,p);
const elX=lerp(3.4,3.65,p),elY=lerp(6.35,4.15,p);
seg([5.0,8.2],[5.0,barY],2,cSteel);
poly([[2.8,barY - 0.18],[3.2,barY],[6.8,barY],[7.2,barY - 0.18]],4.5,cBar);
seg([4.6,1.55],[4.6,3.45],5.5,cBackLimb);
seg([5.4,1.55],[5.4,3.45],5.5,cBackLimb);
poly([[4.55,3.0],[5.45,3.0],[5.65,5.05],[4.35,5.05],[4.55,3.0]],7,cTorso);
glow(4.42,4.35,0.36,0.58,14);
glow(5.58,4.35,0.36,0.58,-14);
head([5.0,5.75],0.36,0);
poly([[4.35,4.95],[elX,elY],[3.15,barY]],5,cLimb);
poly([[5.65,4.95],[10 - elX,elY],[6.85,barY]],5,cLimb);
joint([elX,elY],0.11);joint([10 - elX,elY],0.11);
},
close_grip_pulldown:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
poly([[3.2,1.55],[3.2,8.2],[4.8,8.2]],3.5,cEquip);
seg([4.3,2.9],[6.2,2.9],5,cPad);
joint([4.4,3.55],0.18,'#475569',cSteel);
const hip=[5.2,3.05];
const sh=[lerp(5.35,5.65,p),lerp(5.15,5.0,p)];
const hd=[sh[0] + 0.12,sh[1] + 0.68];
const hand=[lerp(4.8,5.15,p),lerp(7.35,5.05,p)];
const el=[lerp(5.05,5.75,p),lerp(6.25,3.95,p)];
seg([4.8,8.2],hand,2,cSteel);
poly([[4.1,1.55],[4.25,3.35],hip],6.5,cLimb);
seg(hip,sh,8.5,cTorso);
glow(sh[0] + 0.1,4.2,0.38,0.65,12);
head(hd,0.36,-1);
poly([sh,el,hand],5.2,cLimb);
joint(hand,0.15,'#fbbf24','#fff');
joint(el,0.11);joint(sh,0.12);
label(6.8,6.5,'对握V把 · 微后仰挺胸夹肘下拉','#38bdf8');
},
cable_row:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
poly([[2.2,1.55],[2.2,6.2]],4,cEquip);
seg([2.2,2.5],[2.5,3.3],5,cEquip);
seg([4.3,2.4],[7.2,2.4],5,cPad);
const hip=[6.0,2.6];
const sh=[lerp(5.55,6.15,p),4.95];
const hd=[sh[0],5.68];
const hand=[lerp(3.85,5.75,p),3.75];
const el=[lerp(4.7,6.75,p),3.85];
seg([2.2,3.8],hand,2,cSteel);
poly([[2.45,2.9],[4.2,3.25],hip],6.5,cLimb);
seg(hip,sh,8.5,cTorso);
glow(sh[0] + 0.18,4.05,0.38,0.65,5);
head(hd,0.36,-1);
poly([sh,el,hand],5.2,cLimb);
joint(hand,0.14,'#fbbf24','#fff');
joint(el,0.11);joint(sh,0.12);
arrow([4.2,4.35],[5.5,4.35],'#38bdf8');
},
wide_row:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([3.8,3.3],[6.0,5.0],6,cPad);
seg([4.9,1.55],[4.9,4.15],4,cEquip);
const foot=[2.6,1.6],knee=[3.4,2.45],hip=[4.1,3.4],sh=[5.65,4.75],hd=[6.2,5.2];
const hand=[lerp(6.4,5.75,p),lerp(2.55,4.15,p)];
const el=[lerp(6.15,5.5,p),lerp(3.55,5.25,p)];
poly([foot,knee,hip],6.5,cLimb);
seg(hip,sh,8.5,cTorso);
glow(5.05,4.35,0.58,0.32,36);
head(hd,0.35,-2);
poly([sh,el,hand],5.2,cLimb);
barbellSide(hand,0.28);
joint(el,0.11);joint(sh,0.12);
label(6.9,6.2,'俯卧胸贴斜板 · 宽握向上提拉夹背','#38bdf8');
},
barbell_row:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const foot=[4.8,1.55],knee=[5.2,2.85],hip=[3.85,4.15],sh=[5.75,5.35],hd=[6.35,5.75];
const bar=[lerp(5.55,4.65,p),lerp(2.65,4.15,p)];
const el=[lerp(5.65,4.35,p),lerp(3.95,5.25,p)];
poly([foot,knee,hip],6.8,cLimb);
seg(hip,sh,8.8,cTorso);
glow(4.8,4.85,0.65,0.34,32);
head(hd,0.36,-2);
poly([sh,el,bar],5.2,cLimb);
barbellSide(bar,0.38);
joint(knee,0.11);joint(hip,0.13);joint(sh,0.12);joint(el,0.11);
arrow([5.8,2.8],[5.0,4.0],'#38bdf8');
label(5.0,6.9,'屈髋俯身40°腰背挺直 · 贴腿拉向肚脐','#38bdf8');
},
single_arm_row:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
poly([[2.3,1.55],[2.3,6.0]],4,cEquip);
seg([3.9,3.2],[3.9,5.1],5,cPad);
seg([4.3,2.5],[6.8,2.5],5,cPad);
const hip=[5.6,2.65],sh=[5.45 + 0.2 * p,4.95],hd=[sh[0],5.68];
seg([5.35,4.8],[3.95,4.55],4.5,cBackLimb);
const hand=[lerp(3.75,5.45,p),3.75];
const el=[lerp(4.55,6.45,p),3.85];
seg([2.3,3.8],hand,2,cSteel);
poly([[3.8,1.55],[4.1,2.95],hip],6.5,cLimb);
seg(hip,sh,8.5,cTorso);
glow(sh[0] + 0.18,4.05,0.36,0.62,6);
head(hd,0.36,-1);
poly([sh,el,hand],5.2,cLimb);
joint(hand,0.14,'#fbbf24','#fff');
joint(el,0.11);
label(5.6,6.65,'单侧弱侧优先力竭 · 强侧同次即停','#38bdf8');
},
straight_arm_pulldown:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
poly([[2.3,1.55],[2.3,8.1],[3.0,8.1]],4,cEquip);
const foot=[6.0,1.55],knee=[5.75,2.85],hip=[6.45,4.15],sh=[5.25,5.45],hd=[4.75,5.95];
const deg=lerp(165,252,p);
const rad=(deg * Math.PI) / 180;
const armLen=2.05;
const hand=[sh[0] + armLen * Math.cos(rad),sh[1] + armLen * Math.sin(rad)];
const el=[sh[0] + armLen * 0.52 * Math.cos(rad - 0.08),sh[1] + armLen * 0.52 * Math.sin(rad - 0.08)];
const arcPts=[];
for (let d=165;d<=252;d +=15) {
const r=(d * Math.PI) / 180;
arcPts.push([sh[0] + armLen * Math.cos(r),sh[1] + armLen * Math.sin(r)]);
}
poly(arcPts,1.8,'#38bdf8',true);
seg([2.8,8.0],hand,2,cSteel);
poly([foot,knee,hip],6.5,cLimb);
seg(hip,sh,8.5,cTorso);
glow(5.85,4.85,0.55,0.32,-45);
head(hd,0.36,-1);
poly([sh,el,hand],5.2,cLimb);
joint(hand,0.14,'#fbbf24','#fff');
joint(sh,0.13);joint(el,0.1);
label(5.6,7.0,'手肘微屈锁死 · 直臂弧线压向大腿','#38bdf8');
},
face_pull:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
poly([[2.2,1.55],[2.2,7.8]],4,cEquip);
const foot=[6.0,1.55],knee=[5.75,2.95],hip=[6.35,4.15],sh=[6.05,5.75],hd=[5.95,6.48];
const hand=[lerp(4.0,5.85,p),lerp(6.25,6.45,p)];
const el=[lerp(4.85,6.65,p),lerp(5.65,6.15,p)];
seg([2.2,6.35],hand,2,cSteel);
poly([foot,knee,hip],6.5,cLimb);
seg(hip,sh,8.5,cTorso);
glow(6.15,5.75,0.42,0.34,0);
head(hd,0.36,-1);
poly([sh,el,hand],5,cLimb);
joint(hand,0.13,'#fbbf24','#fff');
joint(el,0.11);joint(sh,0.12);
arrow([4.2,6.65],[5.6,6.65],'#38bdf8');
},
bicep_curl:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const foot=[5.1,1.55],knee=[5.1,2.85],hip=[5.1,4.1],sh=[5.1,5.75],hd=[5.1,6.48];
const el=[5.15,4.25];
const ang=(lerp(-72,52,p) * Math.PI) / 180;
const hand=[el[0] - 1.35 * Math.cos(ang),el[1] + 1.35 * Math.sin(ang)];
poly([foot,knee,hip],6.8,cLimb);
seg(hip,sh,8.5,cTorso);
head(hd,0.36,-1);
seg(sh,el,5.5,cLimb);
glow(4.92,5.0,0.26,0.48,0);
seg(el,hand,5,cLimb);
barbellSide(hand,0.26);
joint(sh,0.12);joint(el,0.12);
label(5.0,7.5,'大臂贴紧肋骨不动 · 小臂外上方弯举','#38bdf8');
},
hammer_curl:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const foot=[5.1,1.55],knee=[5.1,2.85],hip=[5.1,4.1],sh=[5.1,5.75],hd=[5.1,6.48];
const el=[5.15,4.25];
const ang=(lerp(-75,48,p) * Math.PI) / 180;
const hand=[el[0] - 1.32 * Math.cos(ang),el[1] + 1.32 * Math.sin(ang)];
poly([foot,knee,hip],6.8,cLimb);
seg(hip,sh,8.5,cTorso);
head(hd,0.36,-1);
seg(sh,el,5.5,cLimb);
glow(4.95,4.95,0.24,0.42,0);
glow((el[0] + hand[0]) * 0.5,(el[1] + hand[1]) * 0.5,0.22,0.36,-30);
seg(el,hand,5.2,cLimb);
dumbbell(hand,0.48,true);
joint(sh,0.12);joint(el,0.12);
label(5.0,7.5,'掌心相对锤式握姿 · 强化肱肌与小臂肱桡肌','#38bdf8');
},
smith_squat:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([4.75,1.55],[4.75,8.15],3.5,cEquip);
seg([4.55,3.8],[4.95,3.8],3,'#ef4444');
const sq=1.0 - p;
const foot=[4.75,1.55];
const knee=[lerp(4.75,4.15,p),lerp(3.05,2.95,p)];
const hip=[lerp(4.95,5.95,p),lerp(4.55,3.15,p)];
const sh=[4.75,lerp(6.35,4.85,p)];
const hd=[4.65,sh[1] + 0.65];
poly([foot,knee,hip],7,cLimb);
seg(hip,sh,8.8,cTorso);
glow((hip[0] + knee[0]) * 0.5,(hip[1] + knee[1]) * 0.5 + 0.12,0.58,0.28,-18);
glow(hip[0] + 0.15,hip[1] + 0.05,0.35,0.35,0);
head(hd,0.36,-1);
barbellSide([4.75,sh[1] - 0.05],0.38);
joint(knee,0.12);joint(hip,0.13);joint(sh,0.12);
},
goblet_squat:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const foot=[4.9,1.55];
const knee=[lerp(4.85,4.15,p),lerp(3.05,2.95,p)];
const hip=[lerp(5.05,5.95,p),lerp(4.55,3.05,p)];
const sh=[lerp(4.95,4.85,p),lerp(6.35,4.85,p)];
const hd=[sh[0] - 0.08,sh[1] + 0.65];
const el=[sh[0] - 0.35,sh[1] - 0.95];
const hand=[sh[0] - 0.55,sh[1] - 0.25];
poly([foot,knee,hip],7,cLimb);
seg(hip,sh,8.8,cTorso);
glow((hip[0] + knee[0]) * 0.5,(hip[1] + knee[1]) * 0.5 + 0.12,0.58,0.28,-15);
head(hd,0.36,-1);
poly([sh,el,hand],5,cLimb);
dumbbell(hand,0.48,true);
joint(knee,0.12);joint(hip,0.13);joint(sh,0.12);
label(5.0,7.6,'双手胸前捧哑铃(高脚杯) · 髋膝同步深蹲','#38bdf8');
},
leg_press:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([2.0,7.2],[6.2,2.9],3.5,cEquip);
seg([6.1,2.2],[7.9,3.6],6,cPad);
const plate=[lerp(3.55,4.65,p),lerp(5.75,4.6,p)];
const knee=[lerp(4.65,5.85,p),lerp(4.35,4.75,p)];
const hip=[6.05,2.45],sh=[7.25,3.45],hd=[7.65,3.9];
seg([plate[0] - 0.45,plate[1] - 0.45],[plate[0] + 0.45,plate[1] + 0.45],6,cBar);
barbellSide([plate[0] - 0.35,plate[1] + 0.35],0.36);
seg(hip,sh,8.5,cTorso);
head(hd,0.35,2);
poly([hip,knee,plate],6.8,cLimb);
glow(5.3,3.55,0.55,0.3,42);
joint(knee,0.12);joint(hip,0.13);
},
rdl:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const foot=[4.9,1.55];
const knee=[5.05,2.95];
const hip=[lerp(4.95,3.75,p),lerp(4.45,4.25,p)];
const sh=[lerp(4.95,5.85,p),lerp(6.35,4.95,p)];
const hd=[lerp(4.95,6.45,p),lerp(7.05,5.25,p)];
const bar=[lerp(5.2,5.15,p),lerp(4.1,2.45,p)];
poly([foot,knee,hip],7,cLimb);
seg(hip,sh,8.8,cTorso);
glow((hip[0] + knee[0]) * 0.5 - 0.18,(hip[1] + knee[1]) * 0.5,0.28,0.58,-32);
glow(hip[0] - 0.12,hip[1] + 0.1,0.36,0.36,0);
head(hd,0.36,1);
seg(sh,bar,5,cLimb);
barbellSide(bar,0.4);
joint(knee,0.12);joint(hip,0.13);joint(sh,0.12);
arrow([4.8,4.45],[3.5,4.45],'#38bdf8');
label(5.0,7.65,'膝微屈固定 · 水平向后推臀 · 杠贴腿滑至胫骨','#38bdf8');
},
bulgarian_split_squat:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([6.4,2.75],[7.8,2.75],6,cPad);
seg([6.7,1.55],[6.7,2.75],4,cEquip);
seg([7.5,1.55],[7.5,2.75],4,cEquip);
const drop=lerp(0,1.15,p);
const frontFoot=[3.6,1.55];
const frontKnee=[lerp(3.75,3.35,p),lerp(3.05,2.85,p)];
const hip=[4.75,4.35 - drop];
const rearKnee=[lerp(5.65,5.55,p),lerp(3.15,2.05,p)];
const rearFoot=[6.85,2.85];
const sh=[4.55,6.15 - drop];
const hd=[4.45,6.82 - drop];
poly([hip,rearKnee,rearFoot],6,cBackLimb);
poly([frontFoot,frontKnee,hip],7,cLimb);
seg(hip,sh,8.5,cTorso);
glow((hip[0] + frontKnee[0]) * 0.5,(hip[1] + frontKnee[1]) * 0.5 + 0.1,0.52,0.28,-25);
head(hd,0.36,-1);
const hand=[4.65,4.25 - drop];
seg(sh,hand,5,cLimb);
dumbbell(hand,0.42,false);
joint(frontKnee,0.12);joint(hip,0.13);joint(rearKnee,0.11);
label(5.0,7.65,'后脚搭凳仅平衡 · 重心踩稳前脚全脚掌下蹲','#38bdf8');
},
hip_adduction:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const isAdd=(animKey==='hip_adduction');
const ang=((isAdd ?lerp(38,9,p):lerp(9,38,p)) * Math.PI) / 180;
const hipL=[4.65,5.4],hipR=[5.35,5.4];
const Lf=[hipL[0] - 2.6 * Math.sin(ang),hipL[1] - 2.6 * Math.cos(ang)];
const Rf=[hipR[0] + 2.6 * Math.sin(ang),hipR[1] - 2.6 * Math.cos(ang)];
seg([3.8,5.6],[6.2,5.6],6,cPad);
poly([[4.4,5.4],[5.6,5.4],[5.5,6.5],[4.5,6.5],[4.4,5.4]],7,cTorso);
head([5.0,7.1],0.36,0);
seg(hipL,Lf,6.8,cLimb);
seg(hipR,Rf,6.8,cLimb);
glow(isAdd ?4.55:4.05,4.4,0.28,0.55,isAdd ?12:-18);
glow(isAdd ?5.45:5.95,4.4,0.28,0.55,isAdd ?-12:18);
joint(hipL,0.12);joint(hipR,0.12);
joint(Lf,0.14,'#fbbf24');joint(Rf,0.14,'#fbbf24');
label(5.0,2.0,isAdd ?'坐姿髋内收：吐气双腿向中间夹紧（内收肌群）':'坐姿髋外展：吐气双腿向两侧展开（臀中肌）','#38bdf8');
},
hip_abduction:(g)=>ANIM_RENDERERS.hip_adduction(g),
calf_raise:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([3.8,1.65],[6.2,1.65],6,cEquip);
const rise=lerp(0,0.85,p);
const toe=[5.35,1.75];
const heel=[4.65,1.72 + rise];
const knee=[4.85,3.45 + rise];
const hip=[4.85,4.95 + rise];
const sh=[4.85,6.55 + rise];
const hd=[4.85,7.22 + rise];
poly([toe,heel,knee,hip],7,cLimb);
seg(hip,sh,8.5,cTorso);
glow(4.58,2.65 + rise,0.28,0.55,6);
head(hd,0.35,1);
joint(heel,0.11);joint(knee,0.12);joint(hip,0.12);
arrow([4.1,1.9],[4.1,2.9],'#38bdf8');
},
leg_extension:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([3.3,3.3],[5.4,3.3],5.5,cPad);
seg([3.3,3.3],[3.05,5.95],5.5,cPad);
seg([4.3,1.55],[4.3,3.3],4,cEquip);
const hip=[3.6,3.55],sh=[3.35,5.5],hd=[3.4,6.2];
const knee=[5.35,3.55];
const ang=(lerp(-80,-4,p) * Math.PI) / 180;
const ankle=[knee[0] + 1.95 * Math.cos(ang),knee[1] + 1.95 * Math.sin(ang)];
seg(hip,sh,8.5,cTorso);
head(hd,0.36,1);
poly([hip,knee,ankle],6.8,cLimb);
glow(4.48,3.82,0.58,0.26,0);
joint(knee,0.12);joint(ankle,0.15,'#fbbf24','#fff');
label(5.8,6.5,'勾脚尖向上蹬直 · 孤立大腿前侧股四头肌','#38bdf8');
},
leg_curl:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([2.5,3.0],[5.2,3.45],6,cPad);
seg([5.2,3.45],[7.2,3.05],6,cPad);
seg([3.5,1.55],[3.5,3.1],4,cEquip);
seg([6.4,1.55],[6.4,3.15],4,cEquip);
const sh=[3.35,3.45],hd=[2.75,3.65],hip=[5.2,3.7];
const knee=[6.95,3.3];
const ang=(lerp(12,108,p) * Math.PI) / 180;
const ankle=[knee[0] + 1.85 * Math.cos(ang),knee[1] + 1.85 * Math.sin(ang)];
seg(sh,hip,8.5,cTorso);
poly([sh,[3.0,2.65],[2.5,2.75]],4.5,cLimb);
head(hd,0.35,-2);
poly([hip,knee,ankle],6.8,cLimb);
glow(6.05,3.78,0.58,0.26,-12);
joint(hip,0.12);joint(knee,0.12);
joint(ankle,0.15,'#fbbf24','#fff');
label(5.0,6.6,'俯卧骨盆贴实垫面 · 勾脚尖向臀部弯举(练腘绳肌)','#38bdf8');
},
bench_press:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([2.4,2.85],[7.1,2.85],6,cPad);
seg([3.1,1.55],[3.1,2.85],4,cEquip);
seg([6.3,1.55],[6.3,2.85],4,cEquip);
seg([6.55,1.55],[6.55,6.7],3.5,cEquip);
const foot=[2.25,1.55],knee=[2.6,2.95],hip=[3.85,3.1],sh=[5.65,3.2],hd=[6.3,3.3];
poly([foot,knee,hip],6.5,cLimb);
seg(hip,sh,8.5,cTorso);
head(hd,0.35,2);
const bar=[lerp(5.15,5.55,p),lerp(3.95,5.95,p)];
const el=[lerp(4.95,5.25,p),lerp(2.65,4.55,p)];
glow(5.25,3.52,0.52,0.3,6);
poly([sh,el,bar],5.2,cLimb);
barbellSide(bar,0.38);
joint(sh,0.12);joint(el,0.11);
arrow([4.5,4.1],[4.7,5.7],'#38bdf8');
},
chest_press:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([2.85,1.55],[2.85,7.1],5,cEquip);
seg([3.05,3.0],[3.05,5.8],6,cPad);
seg([3.05,2.95],[4.5,2.95],5.5,cPad);
const hip=[3.35,3.15],sh=[3.35,5.35],hd=[3.4,6.08];
const hand=[lerp(4.25,6.35,p),4.95];
const el=[lerp(3.05,4.85,p),4.45];
poly([[4.8,1.55],[4.6,3.1],hip],6.5,cLimb);
seg(hip,sh,8.5,cTorso);
glow(3.75,4.95,0.34,0.48,0);
head(hd,0.36,1);
poly([sh,el,hand],5.2,cLimb);
joint(hand,0.14,'#fbbf24','#fff');
joint(sh,0.12);joint(el,0.11);
arrow([4.5,5.55],[6.1,5.55],'#38bdf8');
},
db_press:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([2.6,2.6],[6.1,4.75],6,cPad);
seg([2.2,2.85],[3.1,2.5],5.5,cPad);
seg([3.0,1.55],[3.0,2.7],4,cEquip);
seg([5.2,1.55],[5.2,4.2],4,cEquip);
const foot=[1.85,1.55],knee=[2.15,2.85],hip=[3.1,2.95],sh=[5.25,4.35],hd=[5.85,4.78];
const db=[lerp(5.05,5.15,p),lerp(4.65,6.65,p)];
const el=[lerp(4.65,4.95,p),lerp(3.75,5.55,p)];
poly([foot,knee,hip],6.5,cLimb);
seg(hip,sh,8.5,cTorso);
glow(5.05,4.6,0.44,0.3,30);
head(hd,0.35,2);
poly([sh,el,db],5.2,cLimb);
dumbbell(db,0.55,false);
joint(sh,0.12);joint(el,0.11);
},
chest_dips:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([3.4,1.55],[3.4,4.35],4.5,cEquip);
seg([6.4,1.55],[6.4,4.35],4.5,cEquip);
seg([2.9,4.35],[6.9,4.35],6,cBar);
const hand=[4.95,4.35];
const lift=lerp(0.0,1.25,p);
const sh=[lerp(5.55,5.25,p),4.55 + lift];
const el=[lerp(4.25,4.82,p),lerp(4.55,5.05,p)];
const hip=[sh[0] - 0.95,sh[1] - 1.65];
const knee=[hip[0] - 0.15,hip[1] - 1.05];
const foot=[knee[0] - 0.75,knee[1] + 0.15];
const hd=[sh[0] + 0.32,sh[1] + 0.62];
poly([foot,knee,hip],6.5,cLimb);
seg(hip,sh,8.8,cTorso);
glow(sh[0] + 0.08,sh[1] - 0.42,0.44,0.32,-30);
glow((sh[0] + el[0]) * 0.5,(sh[1] + el[1]) * 0.5 + 0.12,0.32,0.22,15);
head(hd,0.35,1);
poly([sh,el,hand],5.5,cLimb);
joint(hand,0.14,'#fbbf24','#fff');
joint(el,0.12);joint(sh,0.13);joint(hip,0.12);joint(knee,0.11);
arrow([6.3,4.7],[6.3,6.0],'#38bdf8');
label(5.0,7.6,'双手撑双杠 · 躯干前倾30° · 屈肘下放至大臂平行再撑起','#38bdf8');
},
pec_fly:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([3.6,6.1],[6.4,6.1],6,cPad);
const ang=(lerp(74,12,p) * Math.PI) / 180;
const shL=[4.3,5.4],shR=[5.7,5.4];
const Lel=[shL[0] - 1.35 * Math.sin(ang),shL[1] - 1.05 * Math.cos(ang)];
const Lhd=[Lel[0] - 0.45 * Math.sin(ang - 0.55),Lel[1] - 0.95 * Math.cos(ang - 0.55)];
const Rel=[shR[0] + 1.35 * Math.sin(ang),shR[1] - 1.05 * Math.cos(ang)];
const Rhd=[Rel[0] + 0.45 * Math.sin(ang - 0.55),Rel[1] - 0.95 * Math.cos(ang - 0.55)];
poly([[4.3,3.2],[5.7,3.2],shR,shL,[4.3,3.2]],7.5,cTorso);
glow(4.55,5.05,0.38,0.28,-12);
glow(5.45,5.05,0.38,0.28,12);
head([5.0,6.25],0.38,0);
poly([shL,Lel,Lhd],5,cLimb);
poly([shR,Rel,Rhd],5,cLimb);
joint(Lhd,0.13,'#fbbf24');joint(Rhd,0.13,'#fbbf24');
joint(Lel,0.11);joint(Rel,0.11);
label(5.0,2.1,'蝴蝶机：手肘微屈固定 · 掌根如环抱大树向内聚拢','#38bdf8');
},
cable_crossover:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([1.9,1.55],[1.9,8.1],4,cEquip);
seg([8.1,1.55],[8.1,8.1],4,cEquip);
seg([4.7,1.55],[4.85,3.5],6,cLimb);
seg([5.3,1.85],[5.15,3.5],6,cBackLimb);
poly([[4.5,3.5],[5.5,3.5],[5.65,5.45],[4.35,5.45],[4.5,3.5]],7.5,cTorso);
head([5.0,6.18],0.36,0);
const spread=lerp(1.95,0.18,p);
const handY=lerp(5.85,3.95,p);
const elX=lerp(3.35,4.15,p),elY=lerp(5.65,4.65,p);
const Lhd=[5.0 - spread,handY],Rhd=[5.0 + spread,handY];
seg([1.9,7.85],Lhd,2,cSteel);
seg([8.1,7.85],Rhd,2,cSteel);
glow(4.65,4.95,0.36,0.3,-15);
glow(5.35,4.95,0.36,0.3,15);
poly([[4.35,5.35],[elX,elY],Lhd],5,cLimb);
poly([[5.65,5.35],[10 - elX,elY],Rhd],5,cLimb);
joint(Lhd,0.13,'#fbbf24');joint(Rhd,0.13,'#fbbf24');
label(5.0,7.55,'龙门架高位绳索：弓步微前倾 · 环抱聚拢挤压胸中缝','#38bdf8');
},
lateral_raise:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([4.1,2.85],[5.9,2.85],5.5,cPad);
seg([5.0,1.55],[5.0,2.85],4,cEquip);
const ang=(lerp(14,84,p) * Math.PI) / 180;
const shL=[4.25,5.35],shR=[5.75,5.35];
const Lel=[shL[0] - 1.25 * Math.sin(ang),shL[1] - 1.25 * Math.cos(ang)];
const Lhd=[Lel[0] - 0.85 * Math.sin(ang - 0.15),Lel[1] - 0.85 * Math.cos(ang - 0.15)];
const Rel=[shR[0] + 1.25 * Math.sin(ang),shR[1] - 1.25 * Math.cos(ang)];
const Rhd=[Rel[0] + 0.85 * Math.sin(ang - 0.15),Rel[1] - 0.85 * Math.cos(ang - 0.15)];
seg([4.5,1.55],[4.5,2.95],5.5,cLimb);
seg([5.5,1.55],[5.5,2.95],5.5,cLimb);
poly([[4.45,2.95],[5.55,2.95],shR,shL,[4.45,2.95]],7.5,cTorso);
glow(4.15,5.45,0.34,0.3,0);
glow(5.85,5.45,0.34,0.3,0);
head([5.0,6.15],0.36,0);
poly([shL,Lel,Lhd],5,cLimb);
poly([shR,Rel,Rhd],5,cLimb);
dumbbell(Lhd,0.38,false);
dumbbell(Rhd,0.38,false);
joint(shL,0.12);joint(shR,0.12);
joint(Lel,0.11);joint(Rel,0.11);
label(5.0,7.45,'微沉肩不耸肩 · 肘部带动向两侧往远处抬起','#38bdf8');
},
tricep_pushdown:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
poly([[2.8,1.55],[2.8,8.0],[3.4,8.0]],4,cEquip);
const foot=[5.3,1.55],knee=[5.3,2.85],hip=[5.45,4.1],sh=[5.25,5.65],hd=[5.15,6.38];
const el=[5.2,4.15];
const ang=(lerp(35,-76,p) * Math.PI) / 180;
const hand=[el[0] - 1.35 * Math.cos(ang),el[1] + 1.35 * Math.sin(ang)];
seg([3.1,7.9],hand,2,cSteel);
poly([foot,knee,hip],6.5,cLimb);
seg(hip,sh,8.5,cTorso);
glow(5.42,4.9,0.25,0.48,0);
head(hd,0.36,-1);
poly([sh,el,hand],5.2,cLimb);
joint(hand,0.14,'#fbbf24','#fff');
joint(sh,0.12);joint(el,0.12);
label(5.5,7.45,'大臂贴肋固定 · 小臂下压到底向两侧掰开绳索','#38bdf8');
},
overhead_tricep_ext:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
poly([[2.4,1.55],[2.4,7.8]],4,cEquip);
const fRear=[4.4,1.55],fFront=[5.7,1.55],knee=[5.5,2.85],hip=[4.95,4.05];
const sh=[5.15,5.55],hd=[5.2,6.22];
const el=[5.35,6.85];
const deg=lerp(195,45,p);
const rad=(deg * Math.PI) / 180;
const hand=[el[0] + 1.25 * Math.cos(rad),el[1] + 1.25 * Math.sin(rad)];
seg([2.4,5.6],hand,2,cSteel);
seg(fRear,hip,6,cBackLimb);
poly([fFront,knee,hip],6.5,cLimb);
seg(hip,sh,8.5,cTorso);
head(hd,0.35,1);
poly([sh,el,hand],5.2,cLimb);
glow(5.12,6.2,0.24,0.48,-10);
joint(sh,0.12);joint(el,0.12);
joint(hand,0.14,'#fbbf24','#fff');
label(5.4,7.9,'大臂贴耳固定 · 小臂从脑后向头顶上方伸展(练三头长头)','#38bdf8');
},
stretch_chest:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const ln=lerp(0,0.38,p);
seg([6.45,1.55],[6.45,7.6],5,cEquip);
const fRear=[4.1,1.55],fFront=[5.35 + ln,1.55],hip=[4.75 + ln,3.85],sh=[4.85 + ln,5.45],hd=[4.85 + ln,6.18];
seg(fRear,hip,6,cBackLimb);
seg(fFront,hip,6.5,cLimb);
seg(hip,sh,8.5,cTorso);
poly([sh,[6.35,5.4],[6.35,6.55]],5,'#fbbf24');
glow(5.4 + ln * 0.5,5.35,0.5,0.34,0);
head(hd,0.36,-1);
arrow([4.2,4.6],[5.1,4.6],'#38bdf8');
label(5.0,7.45,'肘靠与肩持平立柱 · 弓步身体前压拉伸胸大肌 30s','#38bdf8');
},
stretch_back:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const bs=lerp(0,0.55,p);
seg([2.6,1.55],[2.6,7.2],5,cEquip);
const foot=[5.6,1.55],knee=[5.35,2.85],hip=[6.35 + bs,3.65],sh=[4.75 + bs * 0.6,4.95],hd=[4.45 + bs * 0.5,5.45];
poly([foot,knee,hip],6.5,cLimb);
seg(hip,sh,8.5,cTorso);
seg(sh,[2.6,4.95],5,cLimb);
glow(5.55 + bs * 0.7,4.35,0.62,0.34,-36);
head(hd,0.35,-1);
joint([2.6,4.95],0.13,'#fbbf24');
arrow([6.0,3.65],[7.2,3.65],'#38bdf8');
label(5.2,7.2,'双手握柱 · 屈髋重心向后坐充分拉开背阔肌 30s','#38bdf8');
},
stretch_tricep:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const pr=lerp(0,0.22,p);
const hip=[5.0,3.4],shL=[4.35,5.35],shR=[5.65,5.35],hd=[5.0,6.05];
seg([4.65,1.55],[4.7,3.4],6,cLimb);
seg([5.35,1.55],[5.3,3.4],6,cLimb);
poly([[4.5,3.4],[5.5,3.4],shR,shL,[4.5,3.4]],7.5,cTorso);
head(hd,0.36,0);
const rElbow=[5.45 - pr * 0.4,6.95 - pr];
const rHand=[5.0,5.15 - pr];
poly([shR,rElbow,rHand],5.2,'#fbbf24');
poly([shL,[4.15,6.65],rElbow],4.8,cLimb);
glow(5.6,6.15 - pr * 0.5,0.26,0.52,-10);
joint(rElbow,0.13,'#fbbf24','#fff');
arrow([6.1,7.2],[5.6,6.6],'#38bdf8');
label(5.0,7.75,'一侧手臂过顶屈肘摸背 · 对侧手抱肘向下按压 30s','#38bdf8');
},
stretch_shoulder:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const pr=lerp(0,0.25,p);
const hip=[5.0,3.4],shL=[4.3,5.35],shR=[5.7,5.35],hd=[5.0,6.18];
seg([4.65,1.55],[4.7,3.4],6,cLimb);
seg([5.35,1.55],[5.3,3.4],6,cLimb);
poly([[4.5,3.4],[5.5,3.4],shR,shL,[4.5,3.4]],7.5,cTorso);
head(hd,0.36,0);
const stretchArmEnd=[6.25 - pr * 0.3,5.15 + pr * 0.2];
seg(shL,stretchArmEnd,5.2,'#fbbf24');
poly([shR,[5.45,4.45],[5.25,5.35]],4.8,cLimb);
glow(4.25,5.35,0.38,0.34,0);
joint(shL,0.12);joint(shR,0.12);
label(5.0,7.45,'手臂水平横于胸前 · 沉肩不耸肩 · 对侧手压臂 30s','#38bdf8');
},
stretch_quads_side:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const pull=lerp(0,0.25,p);
const lFoot=[3.1,1.55],lHip=[3.1,3.85],lSh=[3.1,5.45],lHd=[3.1,6.15];
const bKnee=[3.15 - pull * 0.2,2.45],bFoot=[2.35,3.65 + pull];
seg(lFoot,lHip,6,cBackLimb);
poly([lHip,bKnee,bFoot],6.2,'#fbbf24');
seg(lHip,lSh,8,cTorso);
seg(lSh,bFoot,4.5,cLimb);
glow(3.2,3.15,0.25,0.55,5);
head(lHd,0.33,-1);
label(3.0,7.2,'① 抓脚背拉大腿前侧','#fbbf24');
const rHip=[7.0,3.65],rSh=[6.65 - pull,5.25 - pull * 0.5],rHd=[6.45 - pull,5.9 - pull * 0.5];
seg([6.2,1.55],rHip,6,cLimb);
seg([7.8,1.55],rHip,6,cLimb);
seg(rHip,rSh,8,cTorso);
poly([rSh,[6.9 - pull,6.35],[5.8 - pull,6.1]],4.5,'#fbbf24');
glow(7.15,4.5,0.26,0.52,-22);
head(rHd,0.33,0);
label(7.0,7.2,'② 侧倾下压拉体侧链','#38bdf8');
},
warmup_core_brace:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([2.0,1.6],[8.0,1.6],4.5,cPad);
const ext=lerp(0.0,1.0,p);
const hip=[4.6,1.85],sh=[6.3,1.85],hd=[6.95,2.05];
poly([hip,[4.55,3.25],[3.55,3.25]],5.5,cBackLimb);
seg(sh,[6.25,3.65],4.5,cBackLimb);
const movKnee=[lerp(4.5,3.4,ext),lerp(3.25,2.25,ext)];
const movFoot=[lerp(3.5,2.2,ext),lerp(3.25,2.05,ext)];
const movHand=[lerp(6.35,7.75,ext),lerp(3.65,2.25,ext)];
poly([hip,movKnee,movFoot],6.5,cLimb);
seg(sh,movHand,5,'#fbbf24');
seg(hip,sh,8.8,cTorso);
glow(5.45,2.18,0.68,0.28,0);
head(hd,0.34,2);
joint(hip,0.12);joint(sh,0.12);joint(movKnee,0.11);
arrow([5.45,2.85],[5.45,1.95],'#38bdf8');
},
hip_thrust:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([5.8,1.55],[7.6,1.55],4,cEquip);
seg([6.0,1.55],[6.0,3.45],5,cEquip);
seg([7.3,1.55],[7.3,3.45],5,cEquip);
seg([5.75,3.45],[7.55,3.45],6.5,cPad);
const foot=[3.15,1.55];
const knee=[3.2,3.25];
const hipY=lerp(2.15,3.45,p);
const hip=[4.55,hipY];
const sh=[6.15,3.55];
const hd=[6.65,3.95];
poly([foot,knee,hip],7,cLimb);
seg(hip,sh,8.8,cTorso);
glow(4.65,hipY - 0.18,0.48,0.34,0);
head(hd,0.35,2);
barbellSide([4.55,hipY + 0.28],0.38);
joint(knee,0.12);joint(hip,0.13);joint(sh,0.12);
arrow([4.55,2.0],[4.55,4.2],'#38bdf8');
},
stretch_hamstrings:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const bd=lerp(0,0.48,p);
const hip=[3.5,1.95],ankle=[6.65,1.95],toe=[6.85 - bd * 0.35,2.65];
const sh=[4.55 + bd,4.15 - bd * 0.85],hd=[5.05 + bd,4.65 - bd * 0.85];
poly([hip,[5.1,1.95],ankle,toe],6.8,cLimb);
seg(hip,sh,8.5,cTorso);
seg(sh,toe,5,'#fbbf24');
glow(5.1,1.78,0.78,0.24,0);
head(hd,0.35,1);
joint(hip,0.12);joint(ankle,0.11);
arrow([7.1,2.45],[6.4,2.75],'#38bdf8');
label(5.1,6.5,'伸直腿折髋下压 · 用手回拉脚尖 · 静态保持30s','#38bdf8');
},
chest_supported_row:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([2.6,1.8],[5.8,4.1],6,cPad);
seg([3.1,1.5],[3.1,2.15],4,cEquip);
seg([5.2,1.5],[5.2,3.65],4,cEquip);
const ankle=[2.3,1.65],knee=[3.1,2.3],hip=[4.0,2.95],sh=[5.35,3.92],hd=[5.85,4.32];
const hand=[lerp(5.45,4.65,p),lerp(2.15,3.35,p)];
const elb=[lerp(5.4,4.4,p),lerp(3.0,4.35,p)];
glow(4.7,3.65,0.48,0.28,35);
poly([ankle,knee,hip],4.4,cLimb);
seg(hip,sh,5.6,cTorso);
head(hd,0.31,-2);
poly([sh,elb,hand],4.0,cLimb);
dumbbell(hand,0.38,false);
joint(hip);joint(sh);joint(elb);
arrow([5.45,2.2],[4.65,3.35],"#34d399");
label(5.0,5.4,"俯卧上斜哑铃划船：胸贴斜板护腰 · 提肘夹紧中背","#93c5fd");
},
preacher_curl:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([3.1,2.4],[4.2,2.4],6,cPad);
seg([4.6,3.9],[5.5,2.7],6,cPad);
seg([5.0,1.5],[5.0,3.3],4,cEquip);
const hip=[3.6,2.6],sh=[4.35,4.15],hd=[4.35,4.8];
const knee=[4.7,2.5],ankle=[4.8,1.6];
const elb=[5.15,3.15];
const ang=lerp(-0.55,1.35,p);
const hand=[elb[0] + 1.05 * Math.cos(ang),elb[1] + 1.05 * Math.sin(ang)];
glow(4.85,3.65,0.28,0.38,-35);
poly([hip,knee,ankle],4.4,cLimb);
seg(hip,sh,5.4,cTorso);
head(hd,0.31,1);
poly([sh,elb,hand],4.0,cLimb);
dumbbell(hand,0.36,false);
joint(hip);joint(sh);joint(elb);
arrow([6.0,2.6],[5.4,4.2],"#34d399");
label(5.0,5.6,"牧师椅弯举：大臂贴紧斜托垫 · 孤立二头短头与肌峰","#93c5fd");
},
incline_barbell_press:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([2.8,2.1],[5.4,3.55],6,cPad);
seg([5.3,2.3],[6.2,2.0],6,cPad);
seg([4.4,1.5],[4.4,5.8],3.5,cEquip);
const sh=[3.95,2.95],hip=[5.35,2.45],knee=[6.35,2.65],ankle=[6.45,1.6];
const hand=[4.35,lerp(3.35,4.75,p)];
const elb=[lerp(4.45,4.18,p),lerp(2.55,3.85,p)];
glow(4.25,3.18,0.42,0.25,-25);
poly([sh,hip,knee,ankle],5.2,cTorso);
head([3.4,3.25],0.31,2);
poly([sh,elb,hand],4.2,cLimb);
barbellSide(hand,0.42);
joint(sh);joint(elb);joint(hip);
arrow([4.35,3.4],[4.35,4.8],"#34d399");
label(5.0,5.7,"30°上斜杠铃卧推：落点锁骨下2cm · 饱满上胸厚度","#93c5fd");
},
warmup_cat_cow:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([1.8,1.5],[8.2,1.5],4,'#334155');
const hip=[3.6,3.2];
const knee=[3.6,1.6];
const ankle=[2.4,1.6];
const sh=[6.3,3.3];
const hand=[6.3,1.6];
const midSpine=[4.95,lerp(2.85,3.95,p)];
const hd=[7.0,lerp(3.75,2.75,p)];
glow(4.95,midSpine[1],0.55,0.25,0);
poly([ankle,knee,hip],4.2,cLimb);
poly([hip,midSpine,sh],5.2,cTorso);
seg(sh,hand,3.8,cLimb);
head(hd,0.30,p>0.5 ?-2:1);
joint(hip);joint(knee);joint(sh);
arrow([4.95,2.7],[4.95,4.1],'#34d399');
label(5.0,4.8,'四足跪姿 · 吸气延展胸椎 / 吐气高拱背','#93c5fd');
},
warmup_worlds_greatest:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const backFoot=[2.0,1.6];
const backKnee=[3.5,1.9];
const hip=[4.8,2.5];
const frontKnee=[6.4,2.6];
const frontFoot=[6.5,1.6];
const sh=[5.8,3.1];
const supportHand=[5.8,1.6];
const reachHand=[lerp(6.1,5.8,p),lerp(1.8,4.8,p)];
const reachElb=[lerp(6.0,5.8,p),lerp(2.3,3.95,p)];
glow(5.5,2.9,0.48,0.28,15);
poly([backFoot,backKnee,hip],4.0,cBackLimb);
poly([hip,frontKnee,frontFoot],4.5,cLimb);
seg(hip,sh,5.2,cTorso);
seg(sh,supportHand,3.5,cBackLimb);
poly([sh,reachElb,reachHand],3.8,cLimb);
head([6.35,3.35],0.30,1);
joint(hip);joint(frontKnee);joint(sh);
arrow([6.1,2.0],[5.8,4.7],'#38bdf8');
label(5.0,5.1,'深弓步沉髋 · 胸椎向天大幅旋转展开','#93c5fd');
},
warmup_glute_bridge_iso:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([1.8,1.55],[8.0,1.55],4,'#334155');
const sh=[3.0,1.85];
const hip=[4.8,lerp(1.85,3.05,p)];
const knee=[6.4,3.15];
const ankle=[6.5,1.6];
glow(4.75,hip[1] - 0.1,0.45,0.28,-12);
seg(sh,hip,5.5,cTorso);
poly([hip,knee,ankle],4.6,cLimb);
seg([6.2,2.85],[6.2,3.35],3,'#10b981');
head([2.35,1.95],0.30,2);
joint(sh);joint(hip);joint(knee);
arrow([4.8,1.9],[4.8,3.2],'#34d399');
label(5.0,4.5,'脚跟蹬地顶髋 · 膝外撑对抗弹力圈夹臀','#93c5fd');
},
t_bar_row:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const anchor=[8.2,1.6];
const ankle=[3.8,1.6],knee=[4.2,2.75],hip=[3.4,3.85];
const sh=[5.3,4.85],hd=[5.95,5.3];
const barEnd=[lerp(5.85,4.75,p),lerp(2.65,3.95,p)];
const elb=[lerp(5.55,4.25,p),lerp(3.75,4.65,p)];
seg(anchor,barEnd,3.5,cSteel);
barbellSide(barEnd,0.36);
glow(4.4,4.4,0.55,0.30,25);
poly([ankle,knee,hip],4.6,cLimb);
seg(hip,sh,5.6,cTorso);
head(hd,0.32,1);
poly([sh,elb,barEnd],4.0,cLimb);
joint(hip);joint(knee);joint(sh);joint(elb);
arrow([5.8,2.7],[4.75,3.95],'#34d399');
label(5.0,5.8,'T杠地雷管划船：俯身45°稳定髋角 · 提肘夹中背','#93c5fd');
},
pendlay_row:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const ankle=[4.0,1.6],knee=[4.4,2.7],hip=[3.4,3.95];
const sh=[5.6,4.08],hd=[6.25,4.18];
const hand=[lerp(5.5,5.1,p),lerp(1.95,3.65,p)];
const elb=[lerp(5.55,4.8,p),lerp(3.0,4.55,p)];
glow(4.5,4.05,0.60,0.26,4);
poly([ankle,knee,hip],4.6,cLimb);
seg(hip,sh,5.6,cTorso);
head(hd,0.32,1);
poly([sh,elb,hand],4.0,cLimb);
barbellSide(hand,0.42);
joint(hip);joint(knee);joint(sh);joint(elb);
arrow([5.5,2.0],[5.1,3.65],'#34d399');
label(5.0,5.3,'潘德雷划船：躯干平行地面 · 每次从地面死点爆发拉起','#93c5fd');
},
single_arm_pulldown:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([7.3,1.5],[7.3,6.2],4,cEquip);
joint([7.1,6.0],0.14,cSteel,cEquip);
const kneeRear=[4.2,1.6],hip=[4.3,2.9],sh=[4.4,4.45],hd=[4.45,5.1];
const frontKnee=[5.5,2.85],frontFoot=[5.5,1.6];
const hand=[lerp(5.9,4.55,p),lerp(5.35,3.45,p)];
const elb=[lerp(5.2,4.15,p),lerp(4.85,3.35,p)];
seg([7.1,6.0],hand,1.8,cSteel);
glow(4.3,3.75,0.42,0.52,-8);
seg(kneeRear,hip,4.4,cBackLimb);
poly([hip,frontKnee,frontFoot],4.4,cLimb);
seg(hip,sh,5.4,cTorso);
head(hd,0.32,1);
poly([sh,elb,hand],4.0,cLimb);
joint(hip);joint(sh);joint(elb);
arrow([5.8,5.3],[4.55,3.45],'#34d399');
label(4.6,5.8,'单臂高位下拉：手肘朝同侧裤兜下拉 · 榨干下背阔','#93c5fd');
},
back_extension:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([2.2,1.5],[4.8,3.5],5,cEquip);
seg([4.4,3.3],[5.0,3.7],7,cPad);
const ankle=[2.5,1.75],hip=[4.7,3.55];
const ang=lerp(-0.65,0.62,p);
const sh=[hip[0] + 1.65 * Math.cos(ang),hip[1] + 1.65 * Math.sin(ang)];
const hd=[hip[0] + 2.15 * Math.cos(ang),hip[1] + 2.15 * Math.sin(ang)];
glow(4.2,3.3,0.45,0.28,32);
glow(hip[0] + 0.7 * Math.cos(ang),hip[1] + 0.7 * Math.sin(ang),0.45,0.24,ang * 180 / Math.PI);
seg(ankle,hip,4.8,cLimb);
seg(hip,sh,5.6,cTorso);
head(hd,0.31,1);
joint(hip);joint(sh);
arrow([5.9,2.6],[6.1,4.4],'#34d399');
label(5.0,5.5,'罗马椅山羊挺身：以髋为轴俯身 · 起身至身体呈直线即停','#93c5fd');
},
barbell_shrug:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const hipL=[4.6,3.3],hipR=[5.4,3.3];
const footL=[4.55,1.6],footR=[5.45,1.6];
const shY=lerp(4.75,5.12,p);
const shL=[4.2,shY],shR=[5.8,shY];
const handY=lerp(3.15,3.52,p);
const handL=[4.15,handY],handR=[5.85,handY];
glow(4.55,shY + 0.12,0.32,0.20,-18);
glow(5.45,shY + 0.12,0.32,0.20,18);
seg(footL,hipL,4.5,cLimb);seg(footR,hipR,4.5,cLimb);
seg([5.0,3.3],[5.0,4.85],7.0,cTorso);
seg(shL,shR,5.0,cTorso);
seg(shL,handL,3.8,cLimb);seg(shR,handR,3.8,cLimb);
seg([3.5,handY],[6.5,handY],3.2,cBar);
seg([3.65,handY - 0.25],[3.65,handY + 0.25],5,cPlate);
seg([6.35,handY - 0.25],[6.35,handY + 0.25],5,cPlate);
head([5.0,5.55],0.33,0);
joint(shL);joint(shR);
arrow([3.8,4.7],[3.8,5.2],'#34d399');
arrow([6.2,4.7],[6.2,5.2],'#34d399');
label(5.0,6.1,'站姿耸肩：手臂伸直不屈肘 · 双肩垂直向耳垂提拉','#93c5fd');
},
incline_db_curl:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([2.8,1.8],[4.9,4.5],6,cPad);
seg([4.6,2.3],[5.5,2.3],6,cPad);
const hip=[4.75,2.5],sh=[3.75,3.85],hd=[3.4,4.4];
const knee=[5.85,2.55],ankle=[6.0,1.6];
const elb=[3.75,2.65];
const ang=lerp(-1.45,0.85,p);
const hand=[elb[0] + 1.05 * Math.cos(ang),elb[1] + 1.05 * Math.sin(ang)];
glow(3.82,3.25,0.24,0.42,0);
poly([hip,knee,ankle],4.4,cLimb);
seg(hip,sh,5.5,cTorso);
head(hd,0.31,1);
poly([sh,elb,hand],4.0,cLimb);
dumbbell(hand,0.36,false);
joint(sh);joint(elb);joint(hip);
arrow([4.3,1.8],[4.6,3.3],'#34d399');
label(5.0,5.3,'上斜哑铃弯举：大臂垂于体后锁死 · 深度拉长二头长头','#93c5fd');
},
concentration_curl:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([3.2,2.5],[4.6,2.5],6,cPad);
seg([3.9,1.5],[3.9,2.5],4,cEquip);
const hip=[3.8,2.7],knee=[5.3,2.65],ankle=[5.4,1.6];
const sh=[4.85,3.95],hd=[5.35,4.35];
const elb=[5.1,2.75];
const ang=lerp(-1.35,1.05,p);
const hand=[elb[0] + 1.0 * Math.cos(ang),elb[1] + 1.0 * Math.sin(ang)];
glow(4.98,3.35,0.25,0.38,-12);
poly([hip,knee,ankle],4.5,cLimb);
seg(hip,sh,5.4,cTorso);
head(hd,0.31,1);
poly([sh,elb,hand],4.0,cLimb);
dumbbell(hand,0.35,false);
joint(hip);joint(sh);joint(elb);
arrow([5.6,1.9],[5.8,3.5],'#34d399');
label(5.0,5.2,'坐姿集中弯举：大臂抵紧大腿内侧 · 零借力孤立肌峰','#93c5fd');
},
cable_bicep_curl:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([7.2,1.5],[7.2,5.8],4,cEquip);
joint([7.0,1.8],0.14,cSteel,cEquip);
const ankle=[4.2,1.6],knee=[4.3,2.85],hip=[4.2,3.95],sh=[4.3,5.2],hd=[4.35,5.8];
const elb=[4.45,4.05];
const ang=lerp(-0.85,1.15,p);
const hand=[elb[0] + 1.0 * Math.cos(ang),elb[1] + 1.0 * Math.sin(ang)];
seg([7.0,1.8],hand,1.8,cSteel);
glow(4.42,4.62,0.24,0.40,0);
poly([ankle,knee,hip],4.5,cLimb);
seg(hip,sh,5.4,cTorso);
head(hd,0.31,1);
poly([sh,elb,hand],4.0,cLimb);
joint(sh);joint(elb);joint(hip);
arrow([5.3,3.3],[5.0,4.9],'#34d399');
label(4.8,6.25,'低位绳索弯举：手肘锁在腰侧 · 全弧线恒定张力','#93c5fd');
},
conventional_deadlift:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const ankle=[4.8,1.6];
const knee=[lerp(5.25,4.85,p),lerp(2.65,2.85,p)];
const hip=[lerp(3.55,4.75,p),lerp(3.35,3.95,p)];
const sh=[lerp(5.15,4.80,p),lerp(4.35,5.35,p)];
const hd=[lerp(5.65,4.85,p),lerp(4.75,5.95,p)];
const barPt=[4.95,lerp(2.05,3.75,p)];
glow(lerp(3.9,4.6,p),lerp(3.1,3.8,p),0.48,0.32,20);
poly([ankle,knee,hip],4.8,cLimb);
seg(hip,sh,5.8,cTorso);
head(hd,0.32,1);
seg(sh,barPt,3.8,cLimb);
barbellSide(barPt,0.46);
joint(ankle);joint(knee);joint(hip);joint(sh);
arrow([5.6,2.1],[5.6,3.8],'#34d399');
label(5.0,6.3,'传统硬拉：杠铃贴胫骨垂直上升 · 膝髋同步伸展锁定','#93c5fd');
},
sumo_deadlift:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const footL=[3.1,1.6],footR=[6.9,1.6];
const kneeL=[lerp(3.35,3.65,p),lerp(2.55,2.85,p)];
const kneeR=[lerp(6.65,6.35,p),lerp(2.55,2.85,p)];
const hipY=lerp(2.75,3.75,p);
const shY=lerp(4.25,5.15,p);
const barY=lerp(2.05,3.55,p);
glow(4.4,hipY,0.42,0.28,-15);
glow(5.6,hipY,0.42,0.28,15);
poly([footL,kneeL,[4.6,hipY]],4.6,cLimb);
poly([footR,kneeR,[5.4,hipY]],4.6,cLimb);
seg([5.0,hipY],[5.0,shY],6.8,cTorso);
seg([4.3,shY],[5.7,shY],4.8,cTorso);
seg([4.3,shY],[4.5,barY],3.6,cLimb);
seg([5.7,shY],[5.5,barY],3.6,cLimb);
seg([2.7,barY],[7.3,barY],3.2,cBar);
seg([2.9,barY - 0.35],[2.9,barY + 0.35],5.5,cPlate);
seg([7.1,barY - 0.35],[7.1,barY + 0.35],5.5,cPlate);
head([5.0,shY + 0.55],0.32,0);
joint(kneeL);joint(kneeR);
arrow([5.0,2.0],[5.0,3.5],'#34d399');
label(5.0,6.15,'相扑硬拉：宽站距膝外撑 · 双手于大腿内侧垂直拉起','#93c5fd');
},
hack_squat:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([2.2,5.6],[7.2,1.6],3.5,cEquip);
seg([5.8,1.6],[7.3,2.8],5,cEquip);
const slide=lerp(0.0,0.85,1 - p);
const hip=[lerp(3.6,4.7,1 - p),lerp(4.2,3.3,1 - p)];
const sh=[hip[0] - 0.95,hip[1] + 0.78];
const ankle=[6.35,2.15];
const knee=[lerp(5.25,5.65,1 - p),lerp(3.25,3.65,1 - p)];
seg([sh[0] - 0.15,sh[1] + 0.1],[hip[0] + 0.1,hip[1] - 0.1],7,cPad);
glow((hip[0] + knee[0]) * 0.5,(hip[1] + knee[1]) * 0.5,0.48,0.26,-20);
poly([hip,knee,ankle],4.8,cLimb);
seg(hip,sh,5.6,cTorso);
head([sh[0] - 0.38,sh[1] + 0.35],0.31,1);
joint(hip);joint(knee);joint(ankle);
arrow([4.5,3.1],[3.4,4.0],'#34d399');
label(5.0,6.0,'哈克深蹲：后腰贴死斜靠垫 · 沿导轨安全深蹲推起','#93c5fd');
},
barbell_front_squat:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const ankle=[4.8,1.6];
const knee=[lerp(5.55,4.9,p),lerp(2.55,2.85,p)];
const hip=[lerp(4.25,4.65,p),lerp(2.55,3.9,p)];
const sh=[lerp(4.55,4.75,p),lerp(4.0,5.25,p)];
const elb=[sh[0] + 0.95,sh[1] + 0.05];
const barPt=[sh[0] + 0.25,sh[1] + 0.08];
glow((hip[0] + knee[0]) * 0.5,(hip[1] + knee[1]) * 0.5,0.48,0.28,-10);
poly([ankle,knee,hip],4.8,cLimb);
seg(hip,sh,5.8,cTorso);
seg(sh,elb,3.8,cLimb);
head([sh[0],sh[1] + 0.58],0.32,1);
barbellSide(barPt,0.40);
joint(ankle);joint(knee);joint(hip);joint(sh);
arrow([3.8,2.7],[3.8,4.3],'#34d399');
label(5.0,6.2,'颈前深蹲：高抬手肘锁杠于前束 · 躯干直立深蹲','#93c5fd');
},
walking_lunge:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const drop=(1 - p) * 1.05;
const frontFoot=[6.0,1.6];
const frontKnee=[6.0,2.75 - drop * 0.2];
const hip=[4.6,3.85 - drop];
const backKnee=[3.5,2.8 - drop * 0.95];
const backFoot=[2.4,1.6];
const sh=[4.75,5.2 - drop];
const hand=[4.75,3.7 - drop];
glow(5.2,hip[1] - 0.2,0.45,0.28,-15);
poly([backFoot,backKnee,hip],4.2,cBackLimb);
poly([hip,frontKnee,frontFoot],4.8,cLimb);
seg(hip,sh,5.5,cTorso);
seg(sh,hand,3.8,cLimb);
dumbbell(hand,0.38,false);
head([4.8,sh[1] + 0.58],0.32,1);
joint(hip);joint(frontKnee);joint(backKnee);
arrow([4.6,2.7],[4.6,4.0],'#34d399');
label(5.0,6.2,'哑铃箭步蹲：后膝垂直下沉 · 前脚跟蹬地驱动臀腿','#93c5fd');
},
cable_kickback:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([6.8,1.5],[6.8,5.8],4,cEquip);
joint([6.6,1.75],0.14,cSteel,cEquip);
const standFoot=[5.0,1.6],standKnee=[5.0,2.75],hip=[4.7,3.85];
const sh=[5.55,4.95],hd=[5.9,5.45],hand=[6.6,4.5];
const kickKnee=[lerp(4.85,3.85,p),lerp(2.75,3.25,p)];
const kickFoot=[lerp(5.1,2.75,p),lerp(1.75,2.85,p)];
seg([6.6,1.75],kickFoot,1.6,cSteel);
glow(4.45,3.9,0.42,0.30,20);
poly([standFoot,standKnee,hip],4.4,cBackLimb);
poly([hip,kickKnee,kickFoot],4.6,cLimb);
seg(hip,sh,5.4,cTorso);
seg(sh,hand,3.5,cLimb);
head(hd,0.31,1);
joint(hip);joint(kickKnee);
arrow([4.8,2.0],[2.8,2.95],'#34d399');
label(4.6,6.0,'绳索后踢腿：骨盆锁死不塌腰 · 向后上方收缩上臀','#93c5fd');
},
seated_leg_curl:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([3.2,2.6],[3.2,4.8],6,cPad);
seg([3.2,2.6],[5.0,2.6],6,cPad);
seg([4.6,3.15],[5.1,3.15],5,'#f59e0b');
const hip=[3.6,2.85],sh=[3.55,4.4],hd=[3.6,5.05];
const knee=[5.15,2.85];
const ang=lerp(-0.08,-1.65,p);
const ankle=[knee[0] + 1.45 * Math.cos(ang),knee[1] + 1.45 * Math.sin(ang)];
glow(4.4,2.65,0.52,0.24,0);
seg(hip,sh,5.6,cTorso);
head(hd,0.32,1);
poly([hip,knee,ankle],4.8,cLimb);
joint(ankle,0.16,'#f59e0b','#f8fafc');
joint(hip);joint(knee);
arrow([6.4,2.6],[5.2,1.5],'#34d399');
label(5.0,5.8,'坐姿腿弯举：大腿压垫锁死 · 长肌肉长度孤立腘绳肌','#93c5fd');
},
seated_calf_raise:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([3.2,2.7],[4.7,2.7],6,cPad);
seg([5.6,1.5],[6.5,1.5],5,cEquip);
const hip=[3.7,2.9],sh=[3.7,4.45],hd=[3.75,5.1];
const knee=[5.4,lerp(2.85,3.25,p)];
const ball=[5.95,1.7];
const heel=[5.35,lerp(1.52,2.15,p)];
glow(5.45,2.35,0.22,0.45,0);
seg(hip,sh,5.4,cTorso);
head(hd,0.31,1);
poly([hip,knee,heel,ball],4.6,cLimb);
barbellSide([5.35,knee[1] + 0.32],0.32);
joint(hip);joint(knee);joint(heel);
arrow([5.35,1.55],[5.35,2.3],'#34d399');
label(5.0,5.8,'坐姿提踵：屈膝90°屏蔽腓肠肌 · 孤立深层比目鱼肌','#93c5fd');
},
good_morning:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const ankle=[4.6,1.6],knee=[4.75,2.8];
const hip=[lerp(3.65,4.5,p),lerp(3.85,3.95,p)];
const ang=lerp(0.12,1.38,p);
const sh=[hip[0] + 1.55 * Math.cos(ang),hip[1] + 1.55 * Math.sin(ang)];
const hd=[hip[0] + 2.05 * Math.cos(ang),hip[1] + 2.05 * Math.sin(ang)];
glow(4.1,3.3,0.32,0.48,-12);
poly([ankle,knee,hip],4.8,cLimb);
seg(hip,sh,5.6,cTorso);
head(hd,0.31,1);
barbellSide([sh[0] - 0.08,sh[1] + 0.05],0.38);
joint(ankle);joint(knee);joint(hip);joint(sh);
arrow([5.5,4.1],[4.9,5.3],'#34d399');
label(5.0,6.2,'杠铃早安体前屈：微屈膝臀向后推 · 强化腘绳肌与竖脊肌','#93c5fd');
},
push_up:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const ankle=[2.2,1.75];
const sh=[lerp(6.1,5.95,p),lerp(2.25,3.25,p)];
const hip=[lerp(4.15,4.08,p),lerp(2.0,2.5,p)];
const hand=[6.15,1.6];
const elb=[lerp(5.55,6.02,p),lerp(2.35,2.42,p)];
glow(5.75,sh[1] - 0.15,0.42,0.25,15);
poly([ankle,hip,sh],5.4,cTorso);
poly([sh,elb,hand],4.2,cLimb);
head([sh[0] + 0.55,sh[1] + 0.22],0.31,-2);
joint(ankle);joint(hip);joint(sh);joint(elb);
arrow([6.0,2.2],[6.0,3.4],'#34d399');
label(5.0,4.8,'标准俯卧撑：核心夹臀呈刚性直线 · 大臂45°夹角推地','#93c5fd');
},
decline_bench_press:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([2.5,2.2],[6.2,3.1],6,cPad);
seg([6.2,3.1],[6.8,2.5],5,cPad);
const sh=[3.3,2.55],hip=[5.1,2.98],knee=[6.2,3.25],ankle=[6.7,2.65];
const hand=[3.45,lerp(2.95,4.35,p)];
const elb=[3.55,lerp(2.15,3.45,p)];
glow(3.65,2.78,0.44,0.24,14);
poly([sh,hip,knee,ankle],5.2,cTorso);
poly([sh,elb,hand],4.2,cLimb);
head([2.72,2.42],0.31,2);
barbellSide(hand,0.42);
joint(sh);joint(elb);joint(hip);
arrow([3.45,3.0],[3.45,4.4],'#34d399');
label(5.0,5.4,'下斜卧推：落点于下胸乳头线以下 · 雕刻下胸清晰轮廓','#93c5fd');
},
low_to_high_cable_fly:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([2.5,1.5],[2.5,5.8],4,cEquip);
joint([2.7,1.8],0.14,cSteel,cEquip);
const ankle=[4.5,1.6],knee=[4.6,2.8],hip=[4.5,3.9],sh=[4.6,5.15],hd=[4.65,5.75];
const hand=[lerp(4.0,5.75,p),lerp(3.35,5.05,p)];
const elb=[lerp(4.15,5.2,p),lerp(4.15,4.75,p)];
seg([2.7,1.8],hand,1.8,cSteel);
glow(4.85,5.0,0.38,0.25,20);
poly([ankle,knee,hip],4.5,cLimb);
seg(hip,sh,5.4,cTorso);
head(hd,0.31,1);
poly([sh,elb,hand],4.0,cLimb);
joint(sh);joint(elb);joint(hip);
arrow([4.0,3.4],[5.75,5.05],'#34d399');
label(5.0,6.25,'低位上斜绳索夹胸：由下向上捧水环抱 · 精雕上胸中缝','#93c5fd');
},
db_pullover:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([2.8,2.5],[6.2,2.5],6,cPad);
seg([3.4,1.5],[3.4,2.5],4,cEquip);
seg([5.6,1.5],[5.6,2.5],4,cEquip);
const sh=[3.6,2.75],hip=[5.3,2.75],knee=[6.3,2.75],ankle=[6.4,1.6];
const ang=lerp(2.65,1.45,p);
const elb=[sh[0] + 0.85 * Math.cos(ang),sh[1] + 0.85 * Math.sin(ang)];
const hand=[sh[0] + 1.65 * Math.cos(ang),sh[1] + 1.65 * Math.sin(ang)];
glow(4.15,2.95,0.48,0.24,0);
poly([sh,hip,knee,ankle],5.2,cTorso);
head([3.0,2.8],0.31,2);
poly([sh,elb,hand],4.0,cLimb);
dumbbell(hand,0.38,true);
joint(sh);joint(elb);joint(hip);
arrow([2.2,3.5],[3.7,4.4],'#34d399');
label(5.0,5.4,'仰卧哑铃上拉：肘角微屈锁死 · 弧线拉伸胸廓与背阔肌','#93c5fd');
},
arnold_press:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([4.1,2.4],[5.9,2.4],6,cPad);
const shL=[4.2,4.4],shR=[5.8,4.4];
const elbL=[lerp(4.5,3.5,p),lerp(3.65,5.05,p)];
const elbR=[lerp(5.5,6.5,p),lerp(3.65,5.05,p)];
const handL=[lerp(4.65,4.15,p),lerp(4.45,5.85,p)];
const handR=[lerp(5.35,5.85,p),lerp(4.45,5.85,p)];
glow(4.15,4.48,0.32,0.25,20);
glow(5.85,4.48,0.32,0.25,-20);
seg([5.0,2.5],[5.0,4.45],6.8,cTorso);
seg(shL,shR,4.8,cTorso);
head([5.0,5.0],0.32,0);
poly([shL,elbL,handL],4.0,cLimb);
poly([shR,elbR,handR],4.0,cLimb);
dumbbell(handL,0.36,false);
dumbbell(handR,0.36,false);
joint(shL);joint(shR);joint(elbL);joint(elbR);
arrow([4.4,4.3],[4.1,5.8],'#34d399');
arrow([5.6,4.3],[5.9,5.8],'#34d399');
label(5.0,6.3,'阿诺德推举：胸前反握展肘外旋推起 · 前中束全幅度激活','#93c5fd');
},
front_raise:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const ankle=[4.5,1.6],knee=[4.55,2.8],hip=[4.5,3.9],sh=[4.55,5.15],hd=[4.6,5.75];
const ang=lerp(-1.35,0.12,p);
const elb=[sh[0] + 0.9 * Math.cos(ang),sh[1] + 0.9 * Math.sin(ang)];
const hand=[sh[0] + 1.75 * Math.cos(ang),sh[1] + 1.75 * Math.sin(ang)];
glow(4.72,5.2,0.28,0.28,0);
poly([ankle,knee,hip],4.6,cLimb);
seg(hip,sh,5.5,cTorso);
head(hd,0.32,1);
poly([sh,elb,hand],4.0,cLimb);
dumbbell(hand,0.36,false);
joint(sh);joint(elb);joint(hip);
arrow([5.1,3.6],[6.3,5.2],'#34d399');
label(5.0,6.25,'站姿前平举：核心收紧不晃动 · 平举至与视线齐平','#93c5fd');
},
reverse_pec_deck:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([4.1,2.3],[5.9,2.3],6,cPad);
const shL=[4.25,4.55],shR=[5.75,4.55];
const elbL=[lerp(4.45,3.15,p),lerp(4.15,4.55,p)];
const elbR=[lerp(5.55,6.85,p),lerp(4.15,4.55,p)];
const handL=[lerp(4.7,2.35,p),lerp(4.0,4.55,p)];
const handR=[lerp(5.3,7.65,p),lerp(4.0,4.55,p)];
glow(4.15,4.52,0.34,0.24,15);
glow(5.85,4.52,0.34,0.24,-15);
seg([5.0,2.4],[5.0,4.6],6.8,cTorso);
seg(shL,shR,4.8,cTorso);
head([5.0,5.2],0.32,0);
poly([shL,elbL,handL],4.0,cLimb);
poly([shR,elbR,handR],4.0,cLimb);
joint(shL);joint(shR);joint(elbL);joint(elbR);
arrow([4.4,4.1],[2.5,4.6],'#34d399');
arrow([5.6,4.1],[7.5,4.6],'#34d399');
label(5.0,6.0,'蝴蝶机反向飞鸟：沉肩向两侧远端展臂 · 孤立三角肌后束','#93c5fd');
},
cable_lateral_raise:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([2.5,1.5],[2.5,5.8],4,cEquip);
joint([2.7,1.75],0.14,cSteel,cEquip);
const footL=[4.6,1.6],footR=[5.1,1.6];
const hip=[5.15,3.65],shL=[4.55,4.85],shR=[5.85,4.75];
const ang=lerp(-1.25,0.05,p);
const elbR=[shR[0] + 0.85 * Math.cos(ang),shR[1] + 0.85 * Math.sin(ang)];
const handR=[shR[0] + 1.6 * Math.cos(ang),shR[1] + 1.6 * Math.sin(ang)];
seg([2.7,1.75],handR,1.8,cSteel);
glow(5.92,4.82,0.35,0.26,-15);
seg(footL,hip,4.4,cBackLimb);seg(footR,hip,4.4,cLimb);
seg(hip,[5.2,4.8],6.2,cTorso);
seg(shL,[2.5,4.4],3.5,cBackLimb);
poly([shR,elbR,handR],4.0,cLimb);
head([5.25,5.4],0.31,0);
joint(shR);joint(elbR);
arrow([6.2,3.3],[7.3,4.8],'#34d399');
label(5.0,6.15,'单臂绳索侧平举：身体微侧倾 · 底部起全程拉满肩中束','#93c5fd');
},
skull_crusher:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([2.6,2.5],[6.2,2.5],6,cPad);
seg([3.2,1.5],[3.2,2.5],4,cEquip);
seg([5.6,1.5],[5.6,2.5],4,cEquip);
const sh=[3.5,2.75],hip=[5.2,2.75],knee=[6.2,2.75],ankle=[6.3,1.6];
const elb=[3.25,3.85];
const ang=lerp(2.75,1.68,p);
const hand=[elb[0] + 1.05 * Math.cos(ang),elb[1] + 1.05 * Math.sin(ang)];
glow(3.38,3.3,0.24,0.42,12);
poly([sh,hip,knee,ankle],5.2,cTorso);
head([2.85,2.8],0.31,2);
poly([sh,elb,hand],4.2,cLimb);
barbellSide(hand,0.34);
joint(sh);joint(elb);joint(hip);
arrow([2.3,4.1],[3.2,4.9],'#34d399');
label(5.0,5.5,'仰卧曲杆臂屈伸：大臂微后倾锁死 · 仅肘部铰链推直三头','#93c5fd');
},
close_grip_bench_press:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([2.6,2.5],[6.2,2.5],6,cPad);
seg([3.2,1.5],[3.2,2.5],4,cEquip);
seg([5.6,1.5],[5.6,2.5],4,cEquip);
const sh=[3.5,2.78],hip=[5.2,2.78],knee=[6.2,2.78],ankle=[6.3,1.6];
const hand=[4.05,lerp(3.15,4.55,p)];
const elb=[lerp(4.2,3.85,p),lerp(2.45,3.65,p)];
glow(3.75,3.25,0.32,0.25,25);
poly([sh,hip,knee,ankle],5.2,cTorso);
head([2.88,2.82],0.31,2);
poly([sh,elb,hand],4.2,cLimb);
barbellSide(hand,0.42);
joint(sh);joint(elb);joint(hip);
arrow([4.05,3.2],[4.05,4.6],'#34d399');
label(5.0,5.5,'窄距杠铃卧推：双肘贴近肋骨 · 三头肌与内胸复合发力','#93c5fd');
},
plank:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([1.8,1.55],[8.2,1.55],4,'#334155');
const ankle=[2.4,1.65];
const hip=[4.4,2.35 + 0.06 * p];
const sh=[6.3,2.65];
const elb=[6.3,1.65];
const hand=[7.1,1.65];
glow(5.2,2.38,0.65,0.22,8);
poly([ankle,hip,sh],5.6,cTorso);
poly([sh,elb,hand],4.2,cLimb);
head([6.95,2.75],0.30,-2);
joint(ankle);joint(hip);joint(sh);joint(elb);
arrow([6.2,1.9],[5.4,1.9],'#34d399');
arrow([2.6,1.9],[3.4,1.9],'#34d399');
label(5.0,4.5,'RKC平板支撑：骨盆后倾夹臀 · 肘与脚尖向中间对拉','#93c5fd');
},
hanging_leg_raise:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([3.5,6.1],[6.5,6.1],4.5,cSteel);
const hand=[4.8,6.1],sh=[4.8,4.95],hd=[4.85,5.38];
const hip=[lerp(4.8,5.05,p),lerp(3.45,3.75,p)];
const legAng=lerp(-1.52,0.35,p);
const knee=[hip[0] + 1.05 * Math.cos(legAng),hip[1] + 1.05 * Math.sin(legAng)];
const ankle=[knee[0] + 0.95 * Math.cos(legAng - 0.15),knee[1] + 0.95 * Math.sin(legAng - 0.15)];
glow(4.95,3.95,0.28,0.45,0);
seg(hand,sh,3.8,cLimb);
seg(sh,hip,5.6,cTorso);
head(hd,0.30,1);
poly([hip,knee,ankle],4.6,cLimb);
joint(sh);joint(hip);joint(knee);
arrow([5.5,2.2],[6.4,4.1],'#34d399');
label(5.0,6.5,'悬垂举腿：重点将骨盆向上卷起 · 深度缩短下腹直肌','#93c5fd');
},
cable_crunch:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([6.8,1.5],[6.8,6.0],4,cEquip);
joint([6.6,5.8],0.14,cSteel,cEquip);
const ankle=[2.8,1.6],knee=[4.1,1.6],hip=[3.75,2.95];
const sh=[lerp(4.75,5.15,p),lerp(4.35,3.15,p)];
const hd=[lerp(5.1,5.45,p),lerp(4.85,2.85,p)];
const hand=[hd[0] + 0.15,hd[1] + 0.1];
seg([6.6,5.8],hand,1.8,cSteel);
glow(4.55,lerp(3.6,3.05,p),0.38,0.28,-30);
poly([ankle,knee,hip],4.6,cLimb);
poly([hip,[4.35,lerp(3.7,3.35,p)],sh],5.6,cTorso);
head(hd,0.30,1);
seg(sh,hand,3.6,cLimb);
joint(knee);joint(hip);joint(sh);
arrow([5.1,4.5],[5.3,2.9],'#34d399');
label(4.6,5.8,'跪姿绳索卷腹：髋角锁死不动 · 肋骨向骨盆卷曲脊柱','#93c5fd');
},
ab_wheel_rollout:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const knee=[2.8,1.6];
const hip=[lerp(3.4,4.7,p),lerp(2.95,2.35,p)];
const sh=[lerp(4.6,6.35,p),lerp(3.35,2.55,p)];
const wheel=[lerp(4.8,7.35,p),1.75];
glow((hip[0] + sh[0]) * 0.5,(hip[1] + sh[1]) * 0.5,0.55,0.24,-10);
seg(knee,hip,4.8,cLimb);
seg(hip,sh,5.6,cTorso);
seg(sh,wheel,3.8,cLimb);
head([sh[0] + 0.45,sh[1] + 0.15],0.30,-2);
joint(wheel,0.26,'#1e293b','#38bdf8');
joint(knee);joint(hip);joint(sh);
arrow([4.8,2.1],[7.2,2.1],'#38bdf8');
label(5.0,4.8,'跪姿健腹轮：骨盆后倾微拱背 · 腹直肌抗伸展推行拉回','#93c5fd');
},
bicycle_crunch:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([1.8,1.55],[8.2,1.55],4,'#334155');
const hip=[4.8,1.85];
const sh=[3.3,2.35 + 0.25 * p];
const hd=[2.85,2.75 + 0.25 * p];
const kneeA=[lerp(6.2,4.7,p),lerp(2.5,3.15,p)];
const footA=[lerp(7.3,5.5,p),lerp(2.2,3.0,p)];
const kneeB=[lerp(4.7,6.2,p),lerp(3.15,2.5,p)];
const footB=[lerp(5.5,7.3,p),lerp(3.0,2.2,p)];
glow(4.15,2.25,0.48,0.25,-18);
poly([hip,kneeB,footB],4.0,cBackLimb);
poly([hip,kneeA,footA],4.6,cLimb);
seg(hip,sh,5.5,cTorso);
seg(sh,[lerp(3.5,4.5,p),lerp(2.9,3.1,p)],3.6,cLimb);
head(hd,0.30,1);
joint(hip);joint(kneeA);
arrow([3.5,2.9],[4.7,3.2],'#34d399');
label(5.0,4.6,'空中蹬车：卷肩旋转找对侧膝盖 · 雕刻腹内外斜肌','#93c5fd');
},
russian_twist:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const hip=[4.6,1.75],knee=[5.95,2.55],foot=[6.8,1.8];
const sh=[3.65,3.15],hd=[3.2,3.75];
const platePt=[lerp(3.55,4.85,p),lerp(2.35,3.25,p)];
glow(4.15,2.55,0.42,0.28,-35);
poly([hip,knee,foot],4.6,cLimb);
seg(hip,sh,5.6,cTorso);
head(hd,0.31,1);
seg(sh,platePt,3.8,cLimb);
barbellSide(platePt,0.30);
joint(hip);joint(knee);joint(sh);
arrow([3.5,2.3],[4.9,3.3],'#34d399');
label(5.0,4.9,'俄罗斯转体：坐姿后倾45°稳住下肢 · 双肩带动负重转体','#93c5fd');
},
stretch_pigeon_glute:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
seg([1.6,1.55],[8.2,1.55],4,'#334155');
const backFoot=[2.0,1.65],hip=[4.5,1.95];
const frontKnee=[5.8,1.75],frontFoot=[5.2,1.75];
const sh=[lerp(5.5,6.2,p),lerp(3.15,2.35,p)];
const hand=[6.8,1.65];
glow(4.6,1.95,0.48,0.28,0);
seg(backFoot,hip,4.4,cBackLimb);
poly([hip,frontKnee,frontFoot],4.6,cLimb);
seg(hip,sh,5.5,cTorso);
seg(sh,hand,3.6,cLimb);
head([sh[0] + 0.5,sh[1] + 0.25],0.30,1);
joint(hip);joint(frontKnee);
arrow([5.6,3.2],[6.3,2.3],'#38bdf8');
label(5.0,4.6,'鸽子式臀部拉伸：骨盆摆正前俯 · 深度松解臀大肌与梨状肌','#93c5fd');
},
stretch_hip_flexor_cobra:(g)=>{const {animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad}=g;
const backFoot=[2.6,1.6],backKnee=[3.8,1.6];
const hip=[lerp(4.0,4.55,p),2.95];
const frontKnee=[5.85,2.95],frontFoot=[5.85,1.6];
const sh=[lerp(4.0,4.45,p),4.45];
const hand=[lerp(4.0,4.2,p),lerp(5.6,5.95,p)];
glow(4.25,3.1,0.32,0.48,-15);
poly([backFoot,backKnee,hip],4.4,cBackLimb);
poly([hip,frontKnee,frontFoot],4.6,cLimb);
seg(hip,sh,5.5,cTorso);
seg(sh,hand,3.8,cLimb);
head([sh[0] + 0.1,sh[1] + 0.55],0.31,1);
joint(backKnee);joint(hip);joint(frontKnee);joint(sh);
arrow([3.9,2.95],[4.65,2.95],'#38bdf8');
label(5.0,6.3,'半跪姿髂腰肌拉伸：先夹臀骨盆后倾 · 再微推髋高举臂','#93c5fd');
}
};
function drawStage(canvas,ex,nowMs) {
if (!canvas||!ex) return;
const dpr=Math.min(window.devicePixelRatio||1,2);
const W=canvas.clientWidth||380;
const H=canvas.clientHeight||186;
const targetW=Math.round(W * dpr);
const targetH=Math.round(H * dpr);
if (canvas.width!==targetW||canvas.height!==targetH) {
canvas.width=targetW;
canvas.height=targetH;
}
const ctx=canvas.getContext('2d');
if (!ctx) return;
ctx.save();
try {
ctx.setTransform(dpr,0,0,dpr,0,0);
ctx.fillStyle='#0f172a';
ctx.fillRect(0,0,W,H);
const stageW=W - 106;
ctx.strokeStyle='rgba(51, 65, 85, 0.30)';
ctx.lineWidth=1;
for (let gx=34;gx<stageW;gx +=36) {
ctx.beginPath();ctx.moveTo(gx,24);ctx.lineTo(gx,H - 18);ctx.stroke();
}
for (let gy=44;gy<H - 18;gy +=32) {
ctx.beginPath();ctx.moveTo(10,gy);ctx.lineTo(stageW - 6,gy);ctx.stroke();
}
const floorY=H - 28;
ctx.strokeStyle='#475569';
ctx.lineWidth=2;
ctx.beginPath();
ctx.moveTo(10,floorY);
ctx.lineTo(stageW - 6,floorY);
ctx.stroke();
const m=getCycleMetrics(ex.id,nowMs);
const p=m.p;
const animKey=ex.animType||ex.id;
const meta=MUSCLE_MAP_META[animKey]||{view:'front',primary:['chest_mid'],secondary:[],pText:ex.target,sText:''};
ctx.font='bold 10.5px -apple-system, "PingFang SC", sans-serif';
ctx.fillStyle='#f8fafc';
ctx.textAlign='left';
ctx.fillText(m.title,8,16);
ctx.textAlign='right';
ctx.fillStyle=m.phaseIdx===1 ?'#34d399':(m.phaseIdx===2 ?'#fbbf24':'#38bdf8');
ctx.font='bold 9.5px -apple-system, "PingFang SC", sans-serif';
ctx.fillText(`${m.breath} · 张力${Math.round(30 + 70 * p)}%`,W - 8,16);
ctx.textAlign='left';
const barW=(W - 16) / 4;
for (let i=0;i<4;i++) {
ctx.fillStyle=(i===m.phaseIdx) ?'#3b82f6':'#1e293b';
ctx.fillRect(8 + i * barW + 2,H - 8,barW - 4,3);
}
const cx0=stageW * 0.50;
const scale=(H - 62) / 7.2;
const tx=x=>cx0 + (x - 5.0) * scale;
const ty=y=>floorY - (y - 1.5) * scale;
const cTorso=myIdentity==='亲亲' ?'#fb7185':'#60a5fa';
const cLimb=myIdentity==='亲亲' ?'#fda4af':'#93c5fd';
const cBackLimb=myIdentity==='亲亲' ?'rgba(251, 113, 133, 0.45)':'rgba(96, 165, 250, 0.45)';
const cEquip='#64748b';
const cSteel='#cbd5e1';
const cBar='#f8fafc';
const cPlate='#f59e0b';
const cPad='#334155';
let primaryGlowPt=null;
function seg(p1,p2,lw,col,dash=false) {
ctx.save();
ctx.strokeStyle=col;
ctx.lineWidth=lw;
ctx.lineCap='round';
ctx.lineJoin='round';
if (dash) ctx.setLineDash([4,4]);
ctx.beginPath();
ctx.moveTo(tx(p1[0]),ty(p1[1]));
ctx.lineTo(tx(p2[0]),ty(p2[1]));
ctx.stroke();
ctx.restore();
}
function poly(pts,lw,col,dash=false) {
if (!pts||pts.length<2) return;
ctx.save();
ctx.strokeStyle=col;
ctx.lineWidth=lw;
ctx.lineCap='round';
ctx.lineJoin='round';
if (dash) ctx.setLineDash([4,4]);
ctx.beginPath();
pts.forEach((pt,idx)=>idx===0 ?ctx.moveTo(tx(pt[0]),ty(pt[1])):ctx.lineTo(tx(pt[0]),ty(pt[1])));
ctx.stroke();
ctx.restore();
}
function joint(pt,r=0.12,fill='#f8fafc',stroke=cTorso) {
ctx.save();
ctx.beginPath();
ctx.arc(tx(pt[0]),ty(pt[1]),r * scale,0,Math.PI * 2);
if (fill) {ctx.fillStyle=fill;ctx.fill();}
if (stroke) {ctx.strokeStyle=stroke;ctx.lineWidth=1.5;ctx.stroke();}
ctx.restore();
}
function head(pt,r=0.36,faceDir=0) {
ctx.save();
const hx=tx(pt[0]),hy=ty(pt[1]),rad=r * scale;
ctx.beginPath();
ctx.arc(hx,hy,rad,0,Math.PI * 2);
ctx.fillStyle='#e2e8f0';
ctx.fill();
ctx.strokeStyle=cTorso;
ctx.lineWidth=1.8;
ctx.stroke();
ctx.fillStyle='#0f172a';
if (faceDir===1) {
ctx.beginPath();ctx.arc(hx + rad * 0.48,hy - rad * 0.12,1.8,0,Math.PI * 2);ctx.fill();
} else if (faceDir===-1) {
ctx.beginPath();ctx.arc(hx - rad * 0.48,hy - rad * 0.12,1.8,0,Math.PI * 2);ctx.fill();
} else if (faceDir===2) {
ctx.beginPath();ctx.arc(hx + rad * 0.18,hy - rad * 0.48,1.8,0,Math.PI * 2);ctx.fill();
} else if (faceDir===-2) {
ctx.beginPath();ctx.arc(hx + rad * 0.25,hy + rad * 0.48,1.8,0,Math.PI * 2);ctx.fill();
} else {
ctx.beginPath();ctx.arc(hx - rad * 0.28,hy - rad * 0.1,1.5,0,Math.PI * 2);ctx.fill();
ctx.beginPath();ctx.arc(hx + rad * 0.28,hy - rad * 0.1,1.5,0,Math.PI * 2);ctx.fill();
}
ctx.restore();
}
function glow(x,y,rx,ry,rotDeg=0,isSecondary=false) {
if (!isSecondary&&!primaryGlowPt) {
primaryGlowPt=[tx(x),ty(y)];
}
ctx.save();
ctx.translate(tx(x),ty(y));
ctx.rotate((rotDeg * Math.PI) / 180);
const alpha=isSecondary ?(0.16 + 0.22 * p):(0.28 + 0.48 * p);
ctx.fillStyle=isSecondary
?`rgba(245, 158, 11, ${alpha})`
:`rgba(244, 63, 94, ${alpha})`;
ctx.beginPath();
ctx.ellipse(0,0,rx * scale,ry * scale,0,0,Math.PI * 2);
ctx.fill();
if (!isSecondary) {
ctx.strokeStyle=`rgba(253, 164, 175, ${0.40 + 0.45 * p})`;
ctx.lineWidth=1.3;
ctx.stroke();
}
ctx.restore();
}
function arrow(p1,p2,col='#34d399') {
const x1=tx(p1[0]),y1=ty(p1[1]);
const x2=tx(p2[0]),y2=ty(p2[1]);
const ang=Math.atan2(y2 - y1,x2 - x1);
ctx.save();
ctx.strokeStyle=col;
ctx.fillStyle=col;
ctx.lineWidth=2;
ctx.beginPath();
ctx.moveTo(x1,y1);
ctx.lineTo(x2,y2);
ctx.stroke();
ctx.beginPath();
ctx.moveTo(x2,y2);
ctx.lineTo(x2 - 6 * Math.cos(ang - 0.45),y2 - 6 * Math.sin(ang - 0.45));
ctx.lineTo(x2 - 6 * Math.cos(ang + 0.45),y2 - 6 * Math.sin(ang + 0.45));
ctx.closePath();
ctx.fill();
ctx.restore();
}
let stageBottomCaption='';
let stageBottomCaptionCol='#93c5fd';
function label(x,y,txt,col='#93c5fd',align='center') {
stageBottomCaption=txt;
stageBottomCaptionCol=col||'#93c5fd';
}
function barbellSide(pt,r=0.44) {
ctx.save();
const bx=tx(pt[0]),by=ty(pt[1]),rad=r * scale;
ctx.beginPath();
ctx.arc(bx,by,rad,0,Math.PI * 2);
ctx.fillStyle='rgba(245, 158, 11, 0.88)';
ctx.fill();
ctx.lineWidth=2;
ctx.strokeStyle='#fde68a';
ctx.stroke();
ctx.beginPath();
ctx.arc(bx,by,3,0,Math.PI * 2);
ctx.fillStyle='#0f172a';
ctx.fill();
ctx.restore();
}
function dumbbell(pt,w=0.45,vertical=false) {
if (!vertical) {
seg([pt[0] - w * 0.5,pt[1]],[pt[0] + w * 0.5,pt[1]],3,cBar);
seg([pt[0] - w * 0.45,pt[1] - 0.16],[pt[0] - w * 0.45,pt[1] + 0.16],4,cPlate);
seg([pt[0] + w * 0.45,pt[1] - 0.16],[pt[0] + w * 0.45,pt[1] + 0.16],4,cPlate);
} else {
seg([pt[0],pt[1] - w * 0.5],[pt[0],pt[1] + w * 0.5],3,cBar);
seg([pt[0] - 0.16,pt[1] - w * 0.45],[pt[0] + 0.16,pt[1] - w * 0.45],4,cPlate);
seg([pt[0] - 0.16,pt[1] + w * 0.45],[pt[0] + 0.16,pt[1] + w * 0.45],4,cPlate);
}
}
const renderer=ANIM_RENDERERS[animKey];
if (renderer) renderer({animKey,ctx,p,tx,ty,scale,seg,poly,joint,head,glow,arrow,label,barbellSide,dumbbell,cTorso,cLimb,cBackLimb,cEquip,cSteel,cBar,cPlate,cPad});
if (meta&&meta.pText) {
ctx.save();
const tagTxt=`主发力: ${meta.pText}`;
ctx.font='bold 9px -apple-system, "PingFang SC", sans-serif';
const maxTagW=stageW - 14;
const tw=Math.min(maxTagW,ctx.measureText(tagTxt).width + 10);
const bx=8,by=22;
if (primaryGlowPt) {
const [gx,gy]=primaryGlowPt;
ctx.strokeStyle='rgba(244, 63, 94, 0.45)';
ctx.setLineDash([2,2]);
ctx.lineWidth=1;
ctx.beginPath();
ctx.moveTo(bx + tw * 0.5,by + 14);
ctx.lineTo(gx,gy);
ctx.stroke();
ctx.setLineDash([]);
}
ctx.fillStyle='rgba(15, 23, 42, 0.92)';
ctx.strokeStyle='rgba(244, 63, 94, 0.85)';
ctx.lineWidth=1;
ctx.fillRect(bx,by,tw,14);
ctx.strokeRect(bx,by,tw,14);
ctx.fillStyle='#fda4af';
ctx.textAlign='left';
ctx.fillText(tagTxt,bx + 5,by + 10.5,tw - 10);
ctx.restore();
}
if (stageBottomCaption) {
ctx.save();
ctx.font='bold 9px -apple-system, "PingFang SC", sans-serif';
const capMaxW=stageW - 12;
ctx.fillStyle='rgba(15, 23, 42, 0.88)';
ctx.fillRect(6,H - 25,capMaxW,14);
ctx.fillStyle=stageBottomCaptionCol;
ctx.textAlign='left';
ctx.fillText(stageBottomCaption,10,H - 15,capMaxW - 8);
ctx.restore();
}
drawAnatomicalMuscleMap(ctx,W,H,animKey,p);
} catch (err) {
console.error('Animation draw error:',err);
} finally {
ctx.restore();
}
}
let animFrameId=0;
function isAnyAnimLoopNeeded() {
if (document.hidden) return false;
if (currentMainTab==='actions') {
const ex=getCurrentEx();
const mode=(ex&&animStates[ex.id]) ?animStates[ex.id].mode:'loop';
if (mode==='loop') return true;
}
if (isAnimModalOpen) {
const mEx=getExerciseById(modalAnimExId)||getAllExercises()[0];
const mMode=(mEx&&animStates[mEx.id]) ?animStates[mEx.id].mode:'loop';
if (mMode==='loop') return true;
}
return false;
}
function animFrameTick(nowMs) {
animFrameId=0;
if (!isAnyAnimLoopNeeded()) return;
if (currentMainTab==='actions') {
const canvas=document.getElementById('active_anim_canvas');
const ex=getCurrentEx();
const mode=(ex&&animStates[ex.id]) ?animStates[ex.id].mode:'loop';
if (canvas&&ex&&mode==='loop') drawStage(canvas,ex,nowMs);
}
if (isAnimModalOpen) {
const mCanvas=document.getElementById('modal_anim_canvas');
const mEx=getExerciseById(modalAnimExId)||getAllExercises()[0];
const mMode=(mEx&&animStates[mEx.id]) ?animStates[mEx.id].mode:'loop';
if (mCanvas&&mEx&&mMode==='loop') drawStage(mCanvas,mEx,nowMs);
}
if (isAnyAnimLoopNeeded()) {
animFrameId=requestAnimationFrame(animFrameTick);
}
}
function syncAnimationLoopState() {
if (isAnyAnimLoopNeeded()) {
if (!animFrameId) animFrameId=requestAnimationFrame(animFrameTick);
} else if (animFrameId) {
cancelAnimationFrame(animFrameId);
animFrameId=0;
}
}
function startAnimationLoop() {
if (animLoopStarted) return;
animLoopStarted=true;
document.addEventListener('visibilitychange',syncAnimationLoopState);
syncAnimationLoopState();
}
