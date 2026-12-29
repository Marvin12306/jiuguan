// Rebuild the transparent light plates over the original 1086 x 175 paintings.
// Keep strokes legible at roster scale. No filters, scripts, network or raster frames.
const fs = require("node:fs");
const path = require("node:path");
const out = path.resolve(__dirname, "../../frontend");

const pulse = "@keyframes breathe{0%,100%{opacity:.45}50%{opacity:1}}";
const spark = "@keyframes twinkle{0%,100%{opacity:.25;transform:scale(.54)}38%{opacity:1;transform:scale(1.12)}65%{opacity:.62;transform:scale(.8)}}";
const flow = "@keyframes run{to{stroke-dashoffset:-112}}";
const animated = (name, seconds, delay=0, easing="ease-in-out") =>
  'style="animation:'+name+' '+seconds+'s '+easing+' -'+delay+'s infinite"';
const rounded = n => +n.toFixed(2);

function plate(key, level, tint, light, art, extra="") {
  // The outer <g> also gives hosts with static SVG renderers a complete still.
  const css = [pulse,spark,flow,extra].filter(s=>s && art.includes("animation:"+s.split(/[ {]/)[1])).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1086 175" width="1086" height="175">
<defs>
<radialGradient id="mist"><stop stop-color="white"/><stop offset=".19" stop-color="${light}" stop-opacity=".82"/><stop offset=".5" stop-color="${tint}" stop-opacity=".45"/><stop offset="1" stop-color="${tint}" stop-opacity="0"/></radialGradient>
<linearGradient id="silk"><stop stop-color="${tint}" stop-opacity="0"/><stop offset=".34" stop-color="${tint}"/><stop offset=".62" stop-color="${light}"/><stop offset="1" stop-color="${tint}" stop-opacity="0"/></linearGradient>
</defs>
<style>@media(prefers-reduced-motion:no-preference){${css}}</style>
<g fill="${light}">${art}</g>
</svg>\n`;
  fs.writeFileSync(path.join(out,`tavern-realm-${key}-${level}.svg`),svg);
}
function glow(x,y,rx,ry,strength=.72,angle=0) {
  return `<g opacity="${strength}" transform="translate(${x} ${y}) rotate(${angle})"><ellipse rx="${rx}" ry="${ry}" fill="url(#mist)" ${animated("breathe",4.8,(x%13)/3)}/></g>\n`;
}
function stars(...points) {
  return points.map(([x,y,r=8])=>`<g transform="translate(${x} ${y}) scale(${r/10})"><g ${animated("twinkle",rounded(3.2+(x%9)/5),rounded((x+y)%29/8))}><circle r="17" fill="url(#mist)" opacity=".73"/><path d="M0 -14Q1 -1 9 0Q1 1 0 14Q-1 1 -9 0Q-1 -1 0 -14" fill="#fffceb"/></g></g>\n`).join("");
}
// A translucent tapered body and a thinner moving specular highlight on the same curve.
function silk(d, opacity=.5, paint="url(#silk)") {
  return `<path d="${d}Z" fill="${paint}" opacity="${opacity}"/>\n`;
}
function stream(d,delay=0,seconds=5,paint="url(#silk)",width=1.5) {
  return `<g fill="none" stroke-linecap="round"><path d="${d}" stroke="${paint}" stroke-width="${width}"/><path d="${d}" pathLength="100" stroke="#fffbee" stroke-width="${width+.45}" stroke-dasharray="8 104" stroke-dashoffset="8" ${animated("run",seconds,delay,"linear")}/></g>\n`;
}
// I. Separate near and distant curtains of rain travel on the same slant as
// the painting. A moving reflection runs along the wet blade, not the hilt.
function rain() {
  return Array.from({length:7},(_,band)=>{
    const drops=Array.from({length:9},(_,j)=>{
      const x=388+(band*179+j*83)%760, y=-36-(band*83+j*57)%250;
      const size=9+(band*5+j*13)%19;
      return `M${x} ${y}l${-size/2} ${size}`;
    }).join("");
    return `<path d="${drops}" stroke="#cceaff" fill="none" stroke-linecap="round" opacity="${rounded(.17+band*.045)}" stroke-width="${band%3===0?1.15:.75}"><animateTransform attributeName="transform" type="translate" from="0 0" to="-238 476" dur="${rounded(1.36-band*.101)}s" begin="-${rounded(.17+band*.27)}s" repeatCount="indefinite"/></path>\n`;
  }).join("");
}
function gleam(track,seconds,lead) {
  return `<g><animateMotion path="${track}" rotate="auto" dur="${seconds}s" begin="-${lead}s" repeatCount="indefinite"/>
<animate attributeName="opacity" values="0;.97;.72;1;0;0" keyTimes="0;.12;.22;.34;.47;1" dur="${seconds}s" begin="-${lead}s" repeatCount="indefinite"/>
<ellipse rx="82" ry="16" fill="url(#mist)"/><ellipse rx="58" ry="3" fill="url(#mist)"/>
<path d="M-40 0Q-2 -1 3 -14Q1 -1 40 0Q2 1 -3 14Q-1 1 -40 0Z" fill="#f6fdff"/></g>\n`;
}
plate("kingSlayer",1,"#73baff","#d2efff",
  rain()+glow(644,111,117,16,.82,-14)+glow(915,24,71,9,.54,-22)+
  gleam("M498 146L764 80L1020 17",4.9,.31)+
  gleam("M573 174L792 127L1037 73",6.1,3.15)+
  stars([817,67,8],[774,7,5],[502,123,6],[881,50,4]));

// II. One clock couples the descending blade, the impact light and the
// tumbling gold. Quadratic trajectories slow at the apex and fall under gravity.
const strikeSeconds=4.4;
function strike(timing) {
  return `dur="${strikeSeconds}s" begin="-1.26s" repeatCount="indefinite" ${timing}`;
}
function splinters() {
  const pieces=[[-234,85],[-163,147],[-115,101],[-67,177],[-39,97],[34,133],[89,181],[133,81],[191,121],[254,79],[145,158],[-278,114]];
  return pieces.map(([dx,h],i)=>{
    const start=rounded(.27+(i%4)*.018),end=rounded(start+.24+(i%5)*.048);
    const clock=strike(`keyTimes="0;${start};${end};1"`);
    const size=rounded(.42+i%4*.17), spin=(dx<0?-1:1)*(208+i*41);
    // Sample equal time steps: constant horizontal speed, gravity on the vertical axis.
    // Pacing by path length would make the metal slide through the apex at full speed.
    const steps=Array.from({length:13},(_,j)=>j/12);
    const times=steps.map(t=>rounded(start+t*(end-start)));
    const points=steps.map(t=>Math.round(736+t*dx)+" "+Math.round(158-4*h*t*(1-t)+40*t*t));
    return `<g opacity="0"><animateTransform attributeName="transform" type="translate" values="${[points[0],...points,points.at(-1)].join(";")}" ${strike(`keyTimes="0;${times.join(";")};1"`)}/>
<animate attributeName="opacity" values="0;0;1;.8;0;0" ${strike(`keyTimes="0;${start};${rounded(start+.03)};${rounded(end-.1)};${end};1"`)}/>
<g transform="scale(${size})"><g><animateTransform attributeName="transform" type="rotate" values="0;0;${spin};${spin}" ${clock}/>
<ellipse rx="16" ry="8" fill="url(#mist)"/><path d="M-9 -2L4 -4L11 2L-5 1Z" fill="#ffae35"/><path d="M-9 -2L4 -4L-5 1Z" fill="#fff6c0"/></g></g></g>\n`;
  }).join("");
}
plate("kingSlayer",2,"#ff4e0e","#ffcc4e",
  glow(732,157,134,28,.76)+glow(776,83,110,12,.74,-61)+
  `<g><animateMotion path="M826 -10L735 157" calcMode="linear" keyPoints="0;0;1;1" ${strike('keyTimes="0;.04;.27;1"')}/>
<animate attributeName="opacity" values="0;1;1;0;0" ${strike('keyTimes="0;.1;.27;.34;1"')}/>
<ellipse rx="11" ry="62" fill="url(#mist)" transform="rotate(28)"/></g>
<g><animate attributeName="opacity" values=".05;.05;1;.37;.05" ${strike('keyTimes="0;.25;.29;.4;1"')}/>
<ellipse cx="736" cy="157" rx="96" ry="69" fill="url(#mist)"/><ellipse cx="736" cy="157" rx="264" ry="9" fill="url(#mist)"/></g>\n`+
  splinters()+fireline("M727 120Q635 100 559 156",strikeSeconds,.01,.94)+
  fireline("M780 132Q840 113 921 154",strikeSeconds,.01,.82)+
  stars([664,70,7],[896,92,6],[658,6,6],[929,22,5]));

// III. Two moving fans of light behind the eclipse leave the silhouette dark.
function corona() {
  const rays=[-113,-98,-84,-72,-63,60,75,90,104,119].map((angle,i)=>
    `<g transform="translate(747 50) rotate(${angle})"><path d="M-1 -74L${-10-i%4*4} -225L${10+i%4*7} -211L1 -74Z" fill="url(#sunray)" ${animated("corona",rounded(5.4+i*.44),rounded(i*1.55))}/></g>`);
  return '<defs><linearGradient id="sunray" x2="0" y2="1"><stop stop-color="#ffac33" stop-opacity="0"/><stop offset="1" stop-color="#ffffca"/></linearGradient></defs>\n'+rays.join("");
}
plate("kingSlayer",3,"#ffa81c","#fff49c",
  corona()+glow(671,41,23,73,.82,8)+glow(822,46,22,76,.75,-7)+
  glow(748,32,37,14,.58)+glow(881,94,43,7,.53)+
  fireline("M683 91A76 76 0 0 1 701 -11",5.8,.2,.9)+
  fireline("M794 -11A76 76 0 0 1 814 85",5.8,3.1,.9)+
  fireline("M774 77Q712 135 669 174",6.3,1.4,.71)+
  fireline("M708 87C555 115 548 187 344 90",7.8,4.1,.55)+
  [[640,104],[572,130],[484,154],[902,139],[1022,122],[663,140],[540,85],[981,84]].map(([x,y],i)=>
    cinder(`M${x} ${y}q-34 -39 -80 -33t-113 -32`,rounded(4.7+i*.33),rounded(i*2.1),rounded(.39+i%4*.15),1.6)).join("")+
  stars([748,19,8],[881,35,7],[859,91,5],[773,31,5]),
  "@keyframes corona{0%,100%{transform:rotate(-3deg);opacity:.12}47%{transform:rotate(5deg);opacity:.62}}");

// Throne I. Soft ribbons shift above the pass while the gate and bridge stay fixed.
function northernLights() {
  const sky="M332 -16C503 11 478 66 630 85Q497 61 465 9T332 -16Z";
  const fold="M332 -16C430 45 551 22 630 85Q586 29 455 0T332 -16Z";
  const east="M901 65Q1027 14 1061 -26L1082 -27Q1035 32 901 65Z";
  const drift="M901 65Q964 44 1022 -26L1072 -27Q994 62 901 65Z";
  return `<defs><linearGradient id="veil" x2="0" y2="1"><stop stop-color="#7147ff" stop-opacity="0"/><stop offset=".66" stop-color="#8c91ff" stop-opacity=".3"/><stop offset="1" stop-color="#9dfff7" stop-opacity=".65"/></linearGradient></defs>
<path fill="url(#veil)" d="${sky}"><animate attributeName="d" dur="13s" values="${sky};${fold};${sky}" calcMode="spline" keyTimes="0;.5;1" keySplines=".4 0 .6 1;.4 0 .6 1" repeatCount="indefinite"/></path>
<path fill="url(#veil)" d="${east}"><animate attributeName="d" dur="9s" values="${east};${drift};${east}" calcMode="spline" keyTimes="0;.5;1" keySplines=".4 0 .6 1;.4 0 .6 1" repeatCount="indefinite"/></path>
<g><animateTransform attributeName="transform" type="translate" values="-40 4;42 -5;-40 4" dur="14s" repeatCount="indefinite"/>
${glow(533,145,181,20,.62,-8)+glow(962,154,122,26,.56,5)+glow(645,38,124,21,.53,20)}</g>\n`;
}
plate("throne",1,"#707bff","#b4edff",
  northernLights()+glow(865,35,76,67,.38)+glow(808,105,52,12,.54)+
  fireline("M1087 155Q897 130 816 111",8,1.35,.73)+
  [455,598,702,750,867,926].map((x,i)=>
    cinder(`M${x} 0q-22 38 -12 80t-22 99`,rounded(8+i%3*1.4),rounded(i*3.8),rounded(.33+i%3*.1),.43)).join("")+
  stars([506,30,3],[659,60,4],[729,85,5],[812,103,7],[904,94,4],[962,29,5]));

// Throne II. The point of contact is at the tip of the arrow, to the left of
// the shield. The ripple reaches the amethyst before its edge lights up.
function wardImpact() {
  const cycle='dur="4.8s" begin="-1.4s" repeatCount="indefinite"';
  const arcs=[
    "M634 77L646 63L645 58L664 55L679 47L686 51L699 35L712 34",
    "M635 81L650 94L668 96L676 105L689 102L701 110",
    "M634 79L622 92L626 103L618 110L622 118L607 148",
    "M633 77L637 53L629 44L631 32L624 25L622 17"
  ];
  const bolt=arcs.join("");
  // A glint follows the illustrated arrow. Reflected particles start only at impact.
  const sparks=[[-61,-44],[-56,-9],[-38,36],[-34,-60],[-80,-25],[-42,15]].map(([x,y],i)=>
    `<g opacity="0"><animateMotion path="M0 0q${Math.round(x/2)} ${Math.round(y/2)-9} ${x} ${y}" keyPoints="0;0;1;1" calcMode="linear" keyTimes="0;.27;${rounded(.41+i*.018)};1" ${cycle}/>
<animate attributeName="opacity" values="0;0;1;0;0" keyTimes="0;.27;.3;${rounded(.41+i*.018)};1" ${cycle}/><circle r="8" fill="url(#mist)"/><circle r="1.5" fill="#fff"/></g>`).join("");
  return `<g><animateMotion path="M546 60L634 78" keyPoints="0;0;1;1" calcMode="linear" keyTimes="0;.09;.27;1" ${cycle}/>
<animate attributeName="opacity" values="0;0;.85;0;0" keyTimes="0;.09;.23;.31;1" ${cycle}/><ellipse rx="30" ry="4" transform="rotate(12)" fill="url(#mist)"/></g>
<g transform="translate(634 78)">${sparks}<g>
<animate attributeName="opacity" values=".04;.08;.95;.26;.04" keyTimes="0;.22;.3;.46;1" ${cycle}/>
<ellipse rx="72" ry="63" fill="url(#mist)"/><ellipse rx="94" ry="6" transform="rotate(11)" fill="url(#mist)"/>
<g fill="none" transform="translate(-634 -78)"><path d="${bolt}" stroke="#9353ff" stroke-width="5" opacity=".65"/><path d="${bolt}" stroke="#f8edff" stroke-width="1.4"/></g></g>
<g transform="rotate(28) scale(.4 1)"><circle r="12" fill="none" stroke="#e9e7ff" opacity="0">
<animate attributeName="r" values="4;4;86;86" keyTimes="0;.27;.51;1" ${cycle}/>
<animate attributeName="opacity" values="0;0;.75;0;0" keyTimes="0;.27;.32;.51;1" ${cycle}/></circle></g></g>
<g transform="translate(777 74) rotate(10)"><animate attributeName="opacity" values=".1;.1;.9;.14;.1" keyTimes="0;.35;.48;.75;1" ${cycle}/>
<ellipse rx="28" ry="49" fill="url(#mist)"/><path d="M0 -23L14 -3L0 22L-13 -1Z" fill="#d3b0ff" opacity=".43"/></g>\n`;
}
plate("throne",2,"#913fff","#e2afff",
  glow(642,71,88,11,.52,-54)+glow(776,73,28,42,.52,17)+glow(621,111,76,13,.62,-64)+
  stream("M590 172Q607 60 701 -3",.56,4.8,"url(#silk)",1.8)+wardImpact()+
  fireline("M751 173Q666 56 743 19",4.8,3.7,.7)+
  fireline("M769 173Q858 123 873 18",4.8,3.7,.7)+
  stars([718,28,6],[779,63,6],[853,32,5],[617,114,3]));

// Throne III. Ten feathers catch the light in five pairs for ten defences.
// Leave the figure in shadow; the moving highlights stay on the throne.
function giltWings() {
  const tips=[[555,0],[564,19],[579,42],[596,55],[631,70]];
  return tips.map(([x,y],i)=>[x,1549-x].map(edge=>{
    const side=edge<775?-1:1;
    const base=775+side*(92+i*5);
    return `<g transform="translate(${edge} ${y})"><g opacity=".15"><animate attributeName="opacity" values=".08;.08;.84;.32;.08" keyTimes="0;.19;.29;.41;1" dur="6.6s" begin="-${rounded(2.15-.27*i)}s" repeatCount="indefinite"/>
<ellipse rx="52" ry="13" transform="rotate(${-side*20})" fill="url(#mist)"/>
<path d="M0 0Q${-side*33} 14 ${base-edge} ${57-y}Q${-side*42} 21 0 0Z" fill="#ffe497" opacity=".59"/></g></g>\n`;
  }).join("")).join("");
}
plate("throne",3,"#ffbd45","#fff5b0",
  giltWings()+glow(772,18,50,14,.67)+glow(508,73,131,28,.59,-51)+glow(1024,81,113,27,.57,53)+
  fireline("M735 28Q777 -26 818 28",7.8,1.5,.68)+
  fireline("M775 94L775 178",6.6,4.95,.86)+
  fireline("M678 87Q613 175 506 175",8.4,3.7,.69)+
  fireline("M889 87Q927 158 1030 154",8.4,3.7,.69)+
  [456,526,600,687,879,926,981,1021].map((x,i)=>
    cinder(`M${x} -5q-30 48 -13 89t-8 99`,rounded(7+i%4*1.2),rounded(1.72*i),rounded(.37+.15*(i%3)),.82)).join("")+
  stars([686,36,6],[774,12,7],[776,97,6],[858,21,5],[671,101,4],[892,102,5]));

// Shared light effects for the triptychs. Each panel uses local 1086 x 175 coordinates.
function cinder(path,seconds,lead,size,stretch=1) {
  // Rotate with the tangent. Each ember cools before the motion path wraps.
  return `<g><animateMotion path="${path}" rotate="auto" dur="${seconds}s" begin="-${lead}s" repeatCount="indefinite"/>
<g transform="scale(${size})"><animate attributeName="opacity" values="0;.95;.66;.92;0" keyTimes="0;.14;.45;.62;1" dur="${seconds}s" begin="-${lead}s" repeatCount="indefinite"/>
<ellipse rx="${10*stretch}" ry="10" fill="url(#mist)" opacity=".8"/><path fill="#fff3b6" d="M${-6*stretch} 0Q1 -3 2 0Q1 2 -6 0"/></g></g>\n`;
}
function fireline(d,s,lead,width=1) {
  // A short white-hot filament with diffused edges, never a permanent outline.
  return `<g fill="none" stroke-linecap="round">`+
    [[9,"#fc4a09",.21,16],[4,"#ffb128",.62,12],[1.5,"#ffffc8",.96,8]].map(([w,color,o,span])=>
      `<path d="${d}" pathLength="100" stroke="${color}" stroke-width="${rounded(w*width)}" opacity="${o}" stroke-dasharray="${span} ${112-span}" stroke-dashoffset="${(span+8)/2}" ${animated("run",s,lead,"linear")}/>`).join("")+"</g>\n";
}
function updraft(points) {
  return points.map(([x,y,dx,dy],i)=>cinder(
    `M${x} ${y}q-16 -16 4 -38t${dx} ${dy}`,rounded(3.2+i%4*.76),rounded(1.9*i+.7),rounded(.5+i%3*.21))).join("");
}

// I. Flame climbs the quill; stray embers lift off the hot ground.
plate("comeback",1,"#ff4b08","#ffab25",
  glow(683,161,217,15,.74)+glow(720,116,136,22,.62,-9)+
  glow(856,81,78,14,.49,-23)+
  fireline("M535 164C678 91 692 137 837 97Q961 60 1003 0",5.8,.4,1.62)+
  fireline("M624 132Q629 97 663 71",4.8,1.4,.8)+
  fireline("M807 104Q869 81 893 27",5.1,3.7,.9)+
  fireline("M843 98Q904 84 957 84",5.6,4.6,.68)+
  updraft([[541,161,-44,-72],[615,158,36,-98],[727,140,-28,-61],[802,165,27,-96],[991,155,12,-76],[670,120,-44,-58],[829,100,30,-81],[465,172,11,-57]]));

// II. Glints race from the nape along the curling tail. The wake fans backwards.
plate("comeback",2,"#ff321b","#ffb535",
  glow(841,78,114,24,.58,-14)+glow(714,168,183,12,.77,-3)+
  glow(682,78,135,19,.54,21)+glow(908,129,91,7,.48,-6)+
  fireline("M884 45C827 118 707 34 614 -5",3.6,1.6,1.2)+
  fireline("M868 70C758 132 714 153 640 119S496 198 351 86",3.9,.2,1.6)+
  fireline("M849 95C775 125 687 199 609 154Q564 128 455 175",4.4,2.7,.74)+
  fireline("M1014 132Q853 146 664 174",3.1,2.1,.87)+
  cinder("M835 96C727 149 672 90 600 96S468 168 380 100",3.9,1.1,.93,3)+
  cinder("M746 115Q640 107 573 133T435 117",3.4,.1,.6,4)+
  cinder("M793 130Q719 174 565 160",2.9,1.8,.72,3)+
  [35,53,24,74,48,18,39,60].map((height,i)=>{
    const x=806-24*i;
    return cinder(`M${x} ${151+i*4}q-46 ${-height} -106 7`,rounded(1.8+i%3*.41),rounded(i*.61),rounded(.53+i%4*.16),2);
  }).join(""));

// III. A wave of sunlight runs from each shoulder out to the wing tips.
// Asymmetric paths keep the light on the feathers rather than across the face.
function sunbeams() {
  return [[-73,211],[-50,264],[-33,188],[34,222],[57,260],[76,230]].map(([angle,length],i)=>
    `<g transform="translate(789 62) rotate(${angle})"><path d="M0 0L-16 ${length}L13 ${length}Z" fill="url(#ray)" ${animated("fan",rounded(7.2+i*.42),rounded(i*1.7))}/></g>`).join("");
}
plate("comeback",3,"#ff7205","#ffdc5e",
  '<defs><linearGradient id="ray" x2="0" y2="1"><stop stop-color="#fff8ba"/><stop offset="1" stop-color="#ffc049" stop-opacity="0"/></linearGradient></defs>'+
  sunbeams()+glow(779,41,135,108,.42)+glow(805,97,105,24,.58,-9)+
  glow(592,52,132,20,.46,21)+glow(932,74,122,16,.51,-33)+
  [["M769 92C638 89 690 56 585 39Q535 30 467 -9",0],
   ["M729 98Q594 84 531 56T344 -10",.43],
   ["M677 104Q606 128 472 81",.9],
   ["M826 89C865 72 852 42 957 -6",.05],
   ["M835 99Q891 90 956 53T1076 0",.54],
   ["M878 115C921 111 969 72 1022 65",.94]].map(([d,delay],i)=>
     fireline(d,3.8,rounded(3.2-delay),i%3===0?1.48:1.02)).join("")+
  updraft([[407,125,-68,-92],[551,136,-56,-49],[650,172,-25,-55],[728,158,-26,-68],[846,175,24,-74],[939,142,81,-80],[982,147,42,-84],[896,83,47,-70]])+
  cinder("M742 120C599 141 533 102 392 17",4.8,.85,1.1,2)+
  cinder("M860 117Q972 107 1060 15",4.35,1.68,.96,2),
  "@keyframes fan{0%,100%{transform:rotate(-5deg);opacity:.09}45%{transform:rotate(4deg);opacity:.49}}");

// Lucky grove. Anchors are local to each 1086 × 175 crop of the painted atlas.
// Move small pools of light through the grass. The firefly on the right stays
// attached to its painted wings and pulses independently of the dew.
function wisps(...paths) {
  return paths.map(([d,seconds,phase,r])=>
    `<g><animateMotion path="${d}" dur="${seconds}s" begin="-${phase}s" repeatCount="indefinite"/><g ${animated("twinkle",3.9,phase)}><circle r="${r}" fill="url(#mist)"/><circle r="${rounded(r*.13)}"/></g></g>\n`
  ).join("");
}
plate("topFour",1,"#cdff52","#fff588",
  glow(898,77,37,19,.82,28)+glow(797,85,58,28,.52)+
  wisps(["M712 134C752 116 611 97 691 61S760 59 712 134",7,3,12],
    ["M863 141C988 100 944 91 934 87S909 93 863 141",6,2,11],
    ["M562 114C591 62 665 128 601 86S536 148 562 114",11,5,9])+
  stars([836,66,6],[797,85,8],[748,40,5],[901,78,5]));

// The kick of the hind hoof marks the origin of both the crest and the rings.
plate("topFour",2,"#26f2ff","#c8ffff",
  glow(844,130,90,14,.82)+glow(607,115,52,13,.58)+
  [0,1.6,3.2].map(delay=>`<g transform="translate(844 130)"><ellipse rx="100" ry="12" stroke="url(#silk)" fill="none" stroke-width="1.6" ${animated("ripple",4.8,delay,"linear")}/></g>`).join("")+
  stream("M840 130C942 81 864 -17 758 29",.5,3.8,"#c2ffff87",1.65)+
  stream("M856 124C916 75 877 44 841 31",1.3,3.8,"#75e8ff9c",1.2)+
  stream("M550 44Q583 44 591 88T613 116",1.6,2.4,"#adfffe77",1.2)+
  stars([839,130,8],[879,61,6],[610,113,5],[472,133,4],[809,16,5]),
  "@keyframes ripple{0%{transform:scale(.1);opacity:0}18%{opacity:1}100%{transform:scale(1.82);opacity:0}}");

// Split the beam at the gold mounts. Keep the four emerald leaves at (741,59)
// unobscured, including when the scene is viewed at roster size.
plate("topFour",3,"#ffce38","#ffffb6",
  glow(740,22,58,23,.54)+
  stream("M719 61C674 38 653 75 605 54Q570 34 534 23",.4,4.6)+
  stream("M761 61C806 38 838 75 873 59Q904 60 945 27",.4,4.6)+
  stream("M678 54Q624 65 625 15",.2,4.6)+
  stream("M803 54Q865 65 866 13",.2,4.6)+
  wisps(["M456 126Q502 59 557 98T456 126",12,1,9],["M877 125C919 106 930 163 872 152Q842 140 877 125",10,6,10])+
  stars([542,22,6],[582,64,7],[627,73,5],[839,20,6],[867,66,7],[945,27,6]));

// A single gold light stays just ahead of the silver traveler in all three scenes.
function beacon(x,y) {
  return `<defs><radialGradient id="amber"><stop stop-color="#fffde2"/><stop offset=".23" stop-color="#ffbf47" stop-opacity=".82"/><stop offset="1" stop-color="#ff8b16" stop-opacity="0"/></radialGradient></defs>
<g transform="translate(${x} ${y})"><g ${animated("twinkle",4.2,1)}>
<circle r="21" fill="url(#amber)"/><ellipse rx="37" ry="3" fill="url(#amber)"/>
<path d="M0 -16Q1 -1 14 0Q1 1 0 16Q-1 1 -14 0Q-1 -1 0 -16" fill="#fffce1"/></g></g>\n`;
}
// I. Short ripples grow wider towards the viewer. Stagger the two reflections
// so that the lantern and the guiding star do not flicker in unison.
function reflection(x,y,count) {
  return Array.from({length:count},(_,i)=>{
    const w=5+i*2, dx=(i%3-1)*3;
    return `<g transform="translate(${x+dx} ${y+4*i})"><path fill="${i%2?"#fff8d5":"#ffc561"}" d="M-${w} 0Q0 -2 ${w} 0Q2 1.6 -${w} 0" ${animated("ripple",rounded(2.6+i*.23),rounded((i*.83+x%7)/2))}/></g>\n`;
  }).join("");
}
plate("runnerUp",1,"#53aaff","#ecfaff",
  glow(850,42,83,45,.52,-36)+glow(780,114,38,34,.34)+
  glow(786,134,30,13,.22)+beacon(875,119)+
  glow(875,150,19,41,.4)+reflection(875,134,10)+reflection(787,152,6)+
  stream("M753 149Q703 145 645 153T491 155",2,7.6,"url(#silk)",.9)+
  stream("M883 142Q919 136 992 143",1.5,6.2,"url(#silk)",.75)+
  stars([786,134,4],[733,146,6],[654,154,4],[803,24,4],[870,45,6],[704,42,4]),
  "@keyframes ripple{0%,100%{opacity:.16;transform:translate(-3px,0) scaleX(.36)}42%{opacity:1;transform:translate(2px,1px) scaleX(1)}72%{opacity:.55;transform:translate(4px,0) scaleX(.78)}}");

// II. Spray follows short ballistic arcs back from each bow. All the flecks
// start at the waterline and fall into the wake before the path repeats.
function spray(x,y,count,scale) {
  const drops=Array.from({length:count},(_,i)=>{
    const d=rounded(1.3+.24*(i%4)), start=rounded((i*.47+x%11/5)%d);
    const time=`dur="${d}s" begin="-${start}s" repeatCount="indefinite"`;
    return `<g><animateMotion path="M0 0Q${-5-i*3} ${-31-i%3*12} ${-35-i*7} ${i%2*8}" ${time}/><animate attributeName="opacity" values="0;1;.85;0" keyTimes="0;.12;.56;1" ${time}/><circle r="5" fill="url(#mist)"/><circle r="${i%2?1:1.65}" fill="#efffff"/></g>\n`;
  }).join("");
  return `<g transform="translate(${x} ${y}) scale(${scale})">${drops}</g>`;
}
plate("runnerUp",2,"#39d6ff","#e4ffff",
  glow(763,32,112,21,.33,-26)+glow(970,72,58,25,.18,21)+
  glow(807,132,86,29,.62,14)+glow(591,116,119,37,.66,10)+
  glow(1002,125,45,14,.83)+
  silk("M363 111Q475 142 550 117Q600 102 652 142C599 109 566 119 528 129Q460 145 363 111",.46)+
  stream("M834 156C788 148 787 107 741 135S671 169 606 164",.4,3.9)+
  stream("M691 162C648 132 639 136 594 120S528 145 454 132",2.2,4.7)+
  stream("M1025 122Q993 135 949 128T857 131",1.2,4.5,"#fff8db70",1)+
  spray(810,139,6,1)+spray(578,112,3,.78)+spray(1001,127,3,.65)+
  stars([874,77,9],[815,91,5],[969,66,6],[751,129,6],[899,119,5],[650,141,6],[496,124,5]));

// III. Follow the actual gold seams painted on the whale, ending at the
// distant star. Cool stardust falls separately from its tail and near fin.
plate("runnerUp",3,"#579cff","#bcfaff",
  glow(699,13,129,24,.58,-18)+beacon(956,10)+
  glow(615,114,89,23,.46,-12)+glow(785,123,121,21,.41,-37)+
  glow(987,78,142,16,.62,-36)+
  silk("M206 109C307 178 316 74 440 86Q318 97 289 124Q252 133 206 109",.41)+
  stream("M344 36C425 68 406 94 478 69S551 107 649 85",3,6.4,"url(#silk)",1)+
  stream("M520 82C628 115 635 55 716 54Q835 37 901 13",1.4,5.6,"url(#silk)",1.2)+
  fireline("M458 63C531 27 551 108 605 115L623 112Q660 79 685 79L708 85L724 82Q774 30 901 11L956 10",5.6,2.3,.97)+
  cinder("M431 93Q409 112 392 146",3.6,1.8,.58,1.35)+
  cinder("M488 79Q459 88 449 130",4,3.1,.53,1.4)+
  cinder("M753 120Q726 148 712 175",2.8,.4,.71,1.45)+
  cinder("M716 140Q690 158 685 178",3.4,2.1,.48,1.4)+
  cinder("M818 139Q803 164 788 179",3.2,2.4,.59,1.38)+
  stream("M982 60Q1037 51 1087 5",1.8,4.8,"url(#silk)",.78)+
  stars([433,86,6],[605,115,7],[623,112,5],[685,79,7],[708,85,5],[724,82,6],[828,47,3],[980,105,6],[723,141,7],[494,136,6]));

// Single-tier awards only load one light plate.
plate("king",3,"#ff9c29","#fff2a8",
  glow(777,35,146,82,.72)+glow(792,151,232,12,.8)+
  silk("M432 175L708 0H751L561 175M678 175L751 0H763L720 175M927 175L821 0H849L999 175",.76)+
  stream("M682 151Q789 -77 890 151",2,8,"#ffd777")+
  stars([706,103,9],[779,32,15],[856,86,9],[785,128,8],[626,144,7],[907,147,9]));
plate("rollerCoaster",3,"#ff6cb8","#8befff",
  glow(721,62,89,39,.62,17)+glow(843,41,76,43,.65,-22)+
  stream("M369 154C707 13 752 247 894 123S741 -12 820 39",2,5,"#86edff",2)+
  stream("M1086 72C918 261 840 62 730 124S527 -59 728 49",.7,5,"#ff8cb4",2)+
  stars([738,68,10],[816,26,9],[938,74,10],[631,93,11],[840,150,9],[762,120,8]));
plate("allRanks",3,"#ff9e20","#fff4a5",
  glow(753,30,130,55,.57)+glow(792,143,223,24,.72)+
  [584,621,646,686,749,836,896,934,968,1002].map((x,i)=>`<g transform="translate(${x} ${12+i*14})"><circle fill="none" stroke="#ffed9d" stroke-width="1.6" r="${4+i%4*2}" ${animated("float",5,rounded(i*1.42))}/></g>`).join("")+
  stars([701,48,12],[769,25,8],[864,44,9],[920,90,10],[734,148,9],[645,109,10]),
  "@keyframes float{0%{opacity:0;transform:translate(0,70px)}40%{opacity:.94}100%{opacity:0;transform:translate(15px,-90px)}}");
