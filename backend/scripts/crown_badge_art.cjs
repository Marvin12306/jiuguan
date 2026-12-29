// Original vector badges for the crown gallery. Use a 160-unit grid at every tier.
// Paths, not system fonts, keep the silver II legible in 22px roster chips.
const fs = require("node:fs");
const path = require("node:path");
const ink = "#080f2c", frost = "#e2ffff", pearl = "#fffde1";
const metal = "url(#silver)", gold = "url(#gold)", night = "url(#night)";
const ice = "url(#ice)", tide = "url(#tide)", shade = "#162655";
const shape = (d,fill,stroke,width=1) =>
  `<path fill="${fill}"${stroke?` stroke="${stroke}" stroke-width="${width}"`:""} d="${d}"/>\n`;
const line = (d,color,w) => shape(d,"none",color,w);
const at = (transform,body) => `<g transform="${transform}">${body}</g>\n`;
const mirrored = body => body+at("translate(160 0) scale(-1 1)",body);
const stops = colors => colors.map((c,i)=>`<stop offset="${+(i/(colors.length-1)).toFixed(2)}" stop-color="#${c}"/>`).join("");
const gradient = (id,colors,x=".32") =>
  `<linearGradient id="${id}" x1=".1" y1="0" x2="${x}" y2="1">${stops(colors)}</linearGradient>\n`;
const defs = gradient("silver",["ffffff","a8e5ff","f2ffff","7ca4d8","495585","aae7ff","ffffff","559ad4"],".72")+
  gradient("gold",["fffdeb","ffe992","e58b34","9f491d","ffbf42","fff5b1","cb6b24"],".58")+
  gradient("glaze",["ffffff","b9eaff","efffff","6699d0","f2faff","adfaff"],".86")+
  gradient("ice",["ffffff","c0f8ff","5fbaff","3255b4","182859"],".95")+
  gradient("tide",["4af4ff","266dda","1a2b7a","131333","2478c3"],".45")+
  `<radialGradient id="night" cx=".45" cy=".37" r=".67">${stops(["296aca","192e74","0c1240","090f2b","187fea"])}</radialGradient>
<radialGradient id="halo"><stop stop-color="#fffcad"/><stop offset="1" stop-color="#ffae33" stop-opacity="0"/></radialGradient>`;

// The host animates the sparkle so reduced motion also works inside image views.
function star(x,y,r) {
  return at(`translate(${x} ${y}) scale(${r/20})`,
    '<circle r="25" fill="url(#halo)" opacity=".77"/>'+
    shape("M0 -20 5 -5 19 0 5 5 0 20 -5 5 -19 0 -5 -5Z",gold,"#814319",1.5)+
    shape("M0 -20 0 0 -5 -5M19 0H0L5 -5M0 20V0L5 5M-19 0H0L-5 5",pearl)+
    '<path fill="white" d="M0 -10Q1 -1 10 0Q1 1 0 10Q-1 1 -10 0Q-1 -1 0 -10"/>');
}
const glint = (x,y,size) => at(`translate(${x} ${y}) scale(${size/10})`,
  '<path fill="#fffde6" d="M0 -13Q1 -1 10 0Q1 1 0 13Q-1 1 -10 0Q-1 -1 0 -13"/>');

function numeral(y) {
  // Pair of chiselled columns with a full-width serif visible at small sizes.
  const column = shape("M48 0H77L71 9V44L77 53H48L54 44V9Z",metal,ink,3)+
    shape("M49 1H76L68 7H59ZM55 9 60 7V46L55 44Z",frost)+
    shape("M70 9 65 6V47L70 44Z","#415d9b")+
    shape("M55 44 62 40 70 44 75 52H50Z",ice)+
    shape("M57 7H65V41L57 45Z","url(#glaze)")+
    line("M58 9 58 41M64 12V28M52 50 60 44",frost,1.4)+
    shape("M50 1H75L67 4H59Z",metal)+
    line("M51 51H74M51 1H74","#fff",1.8);
  return at(`translate(0 ${y})`,mirrored(column));
}
function gem(x,y,s=1) {
  return at(`translate(${x} ${y}) scale(${s})`,
    shape("M0 -13 11 0 0 16 -11 0Z",ice,gold,3)+
    shape("M0 -11 0 1 -9 0Z",frost)+shape("M0 1 9 0 0 13Z","#1740ad")+
    shape("M0 -6 4 0 0 5 -4 0Z","#79fdff"));
}

function save(key,level,body,palette="") {
  // Only ship gradients referenced by this badge in the local mini app bundle.
  const colors=(defs+palette).replace(/<(linear|radial)Gradient id="(\w+)"[^>]*>.*?<\/\1Gradient>/g,
    (definition,type,id)=>body.includes("url(#"+id+")")?definition:"").trim();
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="160" height="160" viewBox="0 0 160 160" stroke-linejoin="round" stroke-linecap="round">
<defs>${colors}</defs>
${body}</svg>\n`;
  fs.writeFileSync(path.join(__dirname,`../../frontend/tavern-order-${key}-${level}.svg`),svg);
}

// I. An open crescent cradles a single sail and the lantern on the water.
save("runnerUp",1,
  shape("M83 20C144 38 146 103 106 128L51 125C16 88 27 36 83 20Z",night,ink,3)+
  shape("M85 22Q112 33 124 67L94 47 75 41 43 58Z",tide)+
  shape("M86 8C-3 14 -12 136 79 145Q137 145 153 69C126 133 26 113 40 54Q43 25 86 8Z",metal,ink,4)+
  shape("M86 8C13 13 -5 121 79 137Q43 124 31 93C21 55 43 24 86 8Z",ice)+
  line("M69 12C21 26 8 75 30 110M38 56Q35 86 62 100",frost,2)+
  shape("M85 16Q92 29 114 40L87 42Z",metal,ink,2)+
  shape("M81 20 79 43 50 45Q71 37 81 20Z",ice)+
  line("M84 14V48",frost,2)+shape("M83 15Q94 8 106 16L83 21Z",gold,ink,1.5)+
  line("M46 44Q68 33 82 19M87 32 87 40 107 39",frost,1.4)+
  numeral(48)+
  shape("M26 107Q58 121 106 105Q136 100 152 81Q132 123 93 131L70 153 55 134Z",tide,ink,3)+
  shape("M14 99Q47 111 80 105C122 96 133 113 150 77Q141 118 82 116Q45 123 14 99Z",metal,ink,2)+
  shape("M40 119Q98 139 139 104Q113 133 73 136Z",ice)+
  line("M30 108Q67 120 123 106",frost,2)+
  shape("M80 110Q130 107 153 69Q144 104 108 112L97 118Z",ice)+
  line("M92 111Q134 104 151 75M65 129L35 117",frost,2)+
  line("M28 95Q12 45 62 18","#5097dc",1.2)+
  shape("M25 76 28 70 33 79 30 85Z",frost)+
  gem(76,129,.86)+star(123,38,17)+glint(34,44,8)+glint(117,98,5));

// II. Two differently rigged sails lean into the same wind above a long keel.
function sail(warm) {
  const edge=warm?gold:metal, cloth=warm?"#ffdf86":frost;
  const face=warm?"#ca6529":"#2366bf", fold=warm?"#923e27":"#24418a";
  return shape("M54 12Q26 49 6 42Q21 76 7 103Q38 93 55 119Q48 66 54 12Z",edge,ink,4)+
    shape("M49 26Q33 50 13 48Q33 60 49 62Z",cloth)+
    shape("M15 52Q25 74 12 98Q23 85 49 81L49 63Q32 63 15 52Z",face)+
    shape("M16 54Q31 67 44 66Q26 76 15 92Q24 69 16 54Z",edge)+
    shape("M12 99Q28 86 49 83L53 113Q38 94 12 99Z",fold)+
    line("M10 99Q27 88 52 83M8 43Q32 44 53 14",cloth,2)+
    line("M22 61Q25 70 20 83M20 95Q32 90 45 89M22 49 39 42",cloth,1.45)+
    shape("M49 21 25 18 38 25 19 32Q35 36 49 21Z",edge,ink,2);
}
save("runnerUp",2,
  sail(false)+at("translate(160 0) scale(-1 1)",sail(true))+
  shape("M80 5 96 26 124 42 119 97 80 155 41 97 36 42 64 26Z",metal,ink,4)+
  shape("M80 16 94 30 119 44 112 98 80 147 48 98 41 44 66 30Z",night,shade,2)+
  shape("M80 16 93 34 117 44 80 42 42 44 66 32Z",ice)+
  line("M46 54 51 91 80 130 109 91 114 54","#48beff",2)+
  numeral(47)+
  mirrored(shape("M5 84Q22 112 53 102L80 115V154L48 126Q12 126 5 84Z",metal,ink,3)+
    shape("M9 94Q22 118 49 111L80 122V150L51 120Q24 127 9 94Z",tide)+
    line("M15 103Q30 120 54 115L80 131",frost,2))+
  shape("M49 103Q80 130 111 103L80 151Z",gold,ink,2)+
  mirrored(line("M29 107L45 109 65 118M40 35 66 24",pearl,1.6))+
  gem(80,124,.92)+star(80,25,20)+glint(33,49,8)+glint(128,110,7));

// III. The tail, back, baleen and near fin wrap the star chart in one arc.
const chart = shape("M83 16Q113 22 125 49L115 99 75 132 29 88 40 48Z",night,gold,3)+
  shape("M83 16 108 32 115 48Q78 29 36 58Z",tide)+
  shape("M40 50 60 32 80 37 101 30 116 52 98 43H58Z",ice,shade,1.5)+
  line("M46 44Q79 36 110 44",gold,2)+
  shape("M44 43 38 15 66 29 80 3 93 28 116 12 111 41 94 31 80 38 66 31Z",gold,ink,3)+
  shape("M44 38 42 23 64 33 80 11 94 32 110 20 109 33 94 27 80 35 64 28Z",pearl)+
  gem(80,22,.92);
const whale =
  shape("M32 63C28 108 66 118 96 95Q105 89 113 75C121 62 144 51 153 57C155 75 137 109 114 124Q98 135 76 136C38 137 9 109 26 62Z",tide,ink,4)+
  shape("M30 74Q43 128 102 95L132 65 149 58Q127 58 106 89Q61 131 30 74Z",ice)+
  shape("M36 91C58 124 97 111 117 80Q136 56 153 57C153 74 125 102 104 110Q49 134 36 91Z",night)+
  shape("M153 59Q149 117 83 134C46 137 29 113 24 97Q54 136 103 108Q136 91 153 59Z",metal,ink,1.6)+
  line("M152 61Q121 123 58 126M150 68Q125 118 83 129","#425b98",1.9)+
  line("M151 66Q126 113 80 122M107 87Q133 58 148 58",frost,2)+
  line("M112 83Q132 62 147 61M116 86Q129 73 139 72M93 104 105 98","#6097de",1.6)+
  shape("M120 88Q131 79 137 82Q133 90 120 88Z",gold,ink,1.3)+
  '<circle cx="130" cy="85" r="3.3" fill="#141329"/><circle cx="131" cy="84" r="1.5" fill="white"/>'+
  shape("M115 101C111 121 96 141 55 155Q70 137 76 122Q88 111 115 101Z",metal,ink,2.8)+
  shape("M109 107Q89 135 61 151Q78 133 78 124Z",ice)+
  line("M65 148Q80 131 83 122L101 112M80 136Q100 125 109 110",frost,2)+
  shape("M33 90Q24 64 55 37Q31 36 22 52Q16 36 4 28C4 52 2 60 18 69Q12 106 42 124Q25 106 33 90Z",ice,ink,3)+
  shape("M6 33Q21 65 25 61Q37 43 52 38Q37 59 30 75Q16 68 12 59Z",metal)+
  shape("M9 45Q11 61 23 67L18 72M25 68 42 45Q31 53 25 68",shade)+
  line("M26 69Q18 100 43 122M9 37Q22 68 33 52",frost,2)+
  line("M27 83 41 103 59 110 75 108 89 111 108 95 119 93","#ffcf65",1.5)+
  '<path d="M27 83h.1M41 103h.1M75 108h.1M89 111h.1M108 95h.1" stroke="#fff9c6" stroke-width="4"/>';
save("runnerUp",3,chart+at("translate(6 3) scale(.9 .9)",numeral(46))+whale+star(133,33,20)+glint(59,110,7)+glint(42,27,6)+glint(104,118,6));

// Reuse the heavy ornament on the opposite side, including on static renderers.
const pair = (id,body) => `<g id="${id}">${body}</g><use xlink:href="#${id}" transform="translate(160 0) scale(-1 1)"/>\n`;
const disc = (x,y,r,fill,stroke="none",w=1) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${w}"/>\n`;
const amethyst="url(#amethyst)", velvet="url(#velvet)", garnet="url(#garnet)", flame="url(#flame)";
const bronze="#602416", plum="#211037", lavender="#f9e1ff";
const palette=gradient("velvet",["321051","7437af","39165c","1e1034","904ee4"],".88")+
  gradient("amethyst",["fff5ff","f7aeff","b854ff","7231c0","30095c"],".67")+
  gradient("garnet",["ffb082","f7393f","8b092b","45091e","ba122a"],".57")+
  gradient("flame",["fffebe","ffb030","f0440d","a20719","490819"],".55")+
  gradient("brass",["fffde4","ffdf87","e18f38","944111","562019"],".86");
const brass="url(#brass)";

// A cut stone uses an asymmetric highlight and a dark lower facet even at 22px.
function jewel(x,y,size,red=false,edge=gold) {
  return at(`translate(${x} ${y}) scale(${size})`,
    shape("M0 -19 15 0 0 20 -15 0Z",edge,plum,2)+
    shape("M0 -15 11 0 0 16 -11 0Z",red?garnet:amethyst,red?bronze:"#401264",1)+
    shape("M-10 0 0 -14 -4 0 0 15Z",red?"#ff9a65":"#fea9ff")+
    shape("M11 0 0 15 4 0 0 -14Z",red?"#760920":"#571487")+
    shape("M-4 0 0 -9 4 0 0 10Z",red?"#ff5650":"#e181ff")+
    line("M-8 -3 0 -14 4 -8",pearl,1.5));
}

// 不败王座 I. A single moon, three narrow spires, a light in the gate.
const keep =
  disc(79,80,55,night,ink,3)+
  shape("M86 10C-2 5 -15 132 79 143L101 124C26 111 20 43 86 10Z",metal,ink,3)+
  shape("M77 12C6 28 12 120 80 140C-2 130 3 23 77 12Z",amethyst)+
  line("M22 76Q24 32 64 17M37 80Q37 98 63 112",frost,2)+
  shape("M81 13Q94 2 114 16L102 18 110 25Q93 20 81 29Z",velvet,gold,2)+
  line("M80 8V45",pearl,2.4)+
  shape("M59 66 80 20 101 66 96 70V112H64V70Z",metal,ink,3)+
  shape("M60 65 80 24 99 65 80 53Z",amethyst,plum,2)+
  shape("M80 25V53L65 62Z",lavender)+
  shape("M80 63 93 72V109H67V72Z",velvet,plum,2)+
  pair("spire",
    shape("M37 81 49 45 63 81 60 89V122L40 114V89Z",metal,ink,2.8)+
    shape("M39 81 49 48 60 81 49 75Z",amethyst,plum,1.6)+
    shape("M42 89H56V113H42Z",shade)+line("M49 93V104",pearl,3.4)+
    line("M37 84H62",frost,2))+
  shape("M23 99 56 111 80 99 104 111 137 99Q130 135 80 154Q30 135 23 99Z",metal,ink,3)+
  shape("M33 110 52 119 80 110 108 119 127 110Q109 134 80 148Q51 134 33 110Z",velvet)+
  shape("M65 122V106Q65 93 80 84Q95 93 95 106V122Z",night,gold,3)+
  shape("M73 107Q73 99 80 94Q87 99 87 107V120H73Z",pearl)+
  line("M45 120 80 135 115 120M70 80 80 72 90 80",frost,2)+jewel(80,133,.74,false,metal)+
  glint(31,47,9)+glint(115,42,7)+glint(131,85,4);
save("throne",1,keep,palette);

// II. Polished amethyst set in a deeply bevelled kite shield.
const ward =
  shape("M80 5Q49 36 13 24L9 58Q15 120 80 155Q145 120 151 58L147 24Q111 36 80 5Z",gold,plum,4)+
  shape("M80 14Q57 37 19 32Q16 107 80 147Q144 107 141 32Q103 37 80 14Z",velvet,bronze,3)+
  shape("M26 40 80 23 134 40 112 95 80 137 48 95Z",amethyst)+
  shape("M80 22 129 42 104 100 80 139 56 100 31 42Z",velvet)+
  pair("ward",
    line("M80 10Q55 36 15 28M12 57Q18 108 77 150",pearl,2)+
    shape("M80 145Q46 110 29 70Q53 85 80 114Z",gold,plum,2)+
    shape("M80 134 55 100 80 117Z",amethyst)+
    shape("M72 79C49 71 29 62 15 39Q14 67 35 78L27 78Q31 94 52 95L43 99Q51 109 74 97Z",metal,plum,2.4)+
    shape("M19 49Q26 72 67 84Q29 60 19 49M33 80Q45 92 64 89L46 84Z",brass)+
    line("M23 58Q43 78 66 80M39 84 63 92",pearl,2)+
    shape("M64 39Q44 38 53 52L62 53Q41 68 40 44L58 36Z",gold,plum,1))+
  shape("M80 19 109 73 80 128 51 73Z",gold,plum,3)+
  at("translate(80 73) scale(1.53 2.18)",jewel(0,0,1,false,metal))+
  glint(73,57,11)+glint(124,43,6)+glint(46,113,4);
save("throne",2,ward,palette);

// III. Five pairs of swept feathers flank a raised, quilted seat.
const feathers=Array.from({length:5},(_,i)=>{
  const x=5+i*4, y=12+i*21;
  return shape(`M59 ${57+i*13}Q${x+13} ${y+24} ${x} ${y}Q${x-1} ${y+34} 53 ${85+i*11}Z`,brass,plum,2.4)+
    shape(`M${x+3} ${y+7}Q${x+19} ${y+26} 51 ${61+i*13}L46 ${68+i*13}Q${x+9} ${y+28} ${x+3} ${y+7}Z`,gold)+
    line(`M${x+4} ${y+9}Q${x+21} ${y+29} 51 ${63+i*13}`,pearl,1.6);
}).join("");
const seat =
  pair("wings",feathers)+
  shape("M38 110 40 40Q58 42 80 15Q102 42 120 40L122 110 80 144Z",gold,plum,4)+
  shape("M48 114 49 48Q64 45 80 28Q96 45 111 48L112 114Z",velvet,bronze,3)+
  line("M51 66 89 103M49 85 71 106M68 47 109 88M109 66 71 103M111 85 89 106M92 47 51 88","#a267d3",2)+
  shape("M80 46 104 77 80 107 56 77Z",gold,plum,2)+jewel(80,76,1.26)+
  shape("M52 36 44 10 67 25 80 4 93 25 116 10 108 36 80 48Z",gold,plum,3)+
  shape("M51 18 68 30 80 10 92 30 109 18 103 33 80 42 57 33Z",brass)+
  line("M54 35Q80 44 106 35",pearl,2)+jewel(80,28,.78)+
  shape("M42 100Q80 94 118 100L128 140H32Z",brass,plum,3)+
  shape("M48 98Q80 92 112 98L123 118Q80 125 37 118Z",amethyst,plum,2)+
  shape("M40 110Q80 104 120 110V119Q80 124 40 119Z",velvet)+
  pair("carving",
    shape("M38 145 32 103 51 104 58 137Z",gold,plum,2.8)+
    shape("M44 128 40 107 46 108 52 132Z",bronze)+
    disc(41,100,15,gold,plum,2.6)+jewel(41,100,.64))+
  shape("M29 151 42 134H118L131 151Z",gold,ink,3)+
  line("M40 143H120",bronze,2.5)+line("M48 137H114M54 116Q80 121 106 116",pearl,1.5)+jewel(80,137,.85)+
  glint(74,65,9)+glint(22,35,6)+glint(122,98,6);
save("throne",3,seat,palette);

// 弑王者. The blade is the common silhouette. Cold silver yields to a gold
// guard, then a black sun and a garnet mantle. The foreground hides the tang.
const crimson="#530b22", scarlet="#ff4351";
function sword(angle,royal=false) {
  const edge=royal?gold:metal;
  return at(`rotate(${angle} 80 80)`,
    shape("M80 155 66 122 69 48H91L94 122Z",metal,ink,3.5)+
    shape("M80 150 69 119 71 52H80Z",ice)+
    shape("M80 150 90 120 88 55H80Z",shade)+
    shape("M88 55 92 122 80 151Z",metal)+
    line("M70 120 80 149V58M71 83 70 108",frost,2)+
    shape("M74 66 80 91 86 66 80 58Z",gold,ink,1.5)+
    shape("M80 66 82 70 80 81 78 70Z",scarlet)+
    shape("M73 17H87V51H73Z",garnet,ink,3)+
    line("M74 26 86 23M74 33 86 30M74 40 86 37",edge,2.4)+
    jewel(80,13,.58,true,edge)+
    shape("M34 30Q52 44 80 41Q108 44 126 30L119 50 92 59 80 71 68 59 41 50Z",edge,ink,3)+
    pair("guard",
      shape("M39 36 52 47 70 46 66 54 44 48Z",royal?bronze:shade)+
      line("M38 35Q53 45 72 43",pearl,1.8)+
      shape("M48 47 58 47 63 52Z",garnet))+
    jewel(80,49,1.04,true)+glint(75,43,6));
}

// I. A silver blade crosses a wind-torn sash. Negative space separates
// the two tails from the point even when the mark is used on a dark row.
const blade =
  disc(77,83,51,night,ink,3)+
  shape("M106 21C33 4 3 78 24 116Q17 47 106 21Z",metal,ink,2)+
  shape("M53 139Q123 145 136 71Q141 149 53 139Z",ice,ink,2)+
  shape("M107 60C62 95 64 27 6 74L28 75 10 99C54 71 54 119 108 71Z",garnet,crimson,3)+
  shape("M100 64C75 88 41 36 10 73Q58 50 62 104Z",garnet)+
  line("M16 70Q38 56 63 72T97 65","#ff7970",2)+
  shape("M90 68C63 109 108 132 154 91L133 89 146 70Q116 86 90 68Z",garnet,ink,3)+
  line("M95 79Q114 96 137 79M103 104 135 95",scarlet,2)+
  sword(40)+
  line("M39 113 60 88M58 132 82 101",frost,1.5)+
  glint(54,100,7)+glint(35,44,5);
save("kingSlayer",1,blade,palette);

// II. Each half of the coronet has a separate jagged fracture.
const broken =
  disc(80,82,51,"#4a0d22",crimson,2)+
  disc(76,100,53,"url(#halo)")+
  sword(15,true)+
  shape("M8 66Q43 113 47 53L64 76 55 85 65 90 55 96 62 109 47 115 53 137 22 127Z",brass,ink,3)+
  shape("M151 65Q118 117 112 53L95 74 100 87 88 99 99 108 84 122 89 139 135 127Z",brass,ink,3)+
  shape("M14 78Q39 107 48 68L56 78 50 88 57 93 50 101 52 109 24 116Z",gold)+
  shape("M145 79Q117 110 111 68L102 78 106 90 95 99 107 109 99 114 134 117Z",gold)+
  line("M22 116 53 107M97 111 135 116M14 75Q37 104 46 60M149 71Q119 110 112 57",pearl,2.7)+
  shape("M20 116 48 126 53 137 22 128ZM94 126 136 119 134 127 90 139Z",gold,bronze,1.8)+
  at("rotate(-13 37 99)",jewel(37,99,.78,true))+
  at("rotate(14 121 100)",jewel(121,100,.78,true))+
  shape("M59 115 40 73 66 98 58 66 74 91 96 67 82 96 104 87 87 105 96 121 79 113 55 135Z",flame)+
  shape("M68 115 57 86 72 103 85 77 81 103 93 96 73 117 61 147Z",pearl)+
  shape("M9 49 19 32 26 50 21 59ZM126 53 141 37 144 50ZM103 136 114 140 105 149Z",gold,crimson,1.8)+
  line("M106 71 125 29M60 130 42 145","#ffd57b",2)+
  glint(71,104,12)+glint(19,116,7)+glint(124,82,5);
save("kingSlayer",2,broken,palette);

// III. A dark eclipse gives the upright blade a quiet, high-contrast center.
const corona=Array.from({length:20},(_,i)=>at(`rotate(${i*18} 80 69)`,
  shape(`M74 22Q80 13 84 ${i%2?4:12}L87 24Z`,i%2?flame:gold))).join("");
const eclipse =
  corona+disc(80,69,54,flame,crimson,2)+disc(80,69,49,gold)+
  disc(80,69,46,"#230e22",pearl,2)+disc(80,69,40,"#100a19",bronze,1.5)+
  pair("orbit",shape("M39 50 42 44 45 51 42 57Z M56 48 58 45 60 48 58 51Z",gold))+
  pair("mantle",
    shape("M79 77C53 58 26 67 7 48Q6 65 30 82Q10 114 4 139Q25 128 40 135L70 149 83 106Z",garnet,ink,3)+
    shape("M72 88Q46 81 11 53Q21 76 45 87Q25 104 10 133Q42 130 49 136Z",garnet)+
    shape("M56 98Q45 128 40 132L59 138 70 93Z",crimson)+
    line("M9 134Q41 119 70 143M20 62Q34 75 60 77",gold,2.8)+
    shape("M14 130Q44 120 64 102L58 131Q39 119 14 130Z",crimson)+
    line("M12 130Q44 115 67 137M24 100Q34 89 35 84M53 134Q58 128 61 110",brass,1.6)+
    line("M27 118Q36 96 62 85M42 115Q46 100 58 92",scarlet,2)+
    shape("M43 92 61 78 52 103 30 110Z",gold,crimson,2)+
    shape("M36 106 50 99 57 84Z",bronze))+
  at("translate(-4 24) scale(1.05 .86)",sword(0,true))+
  shape("M43 11 65 25 80 3 95 25 117 11 105 42Q80 35 55 42Z",gold,ink,3)+
  shape("M48 17 64 30 80 10 96 30 112 17 102 39Q80 33 58 39Z",brass)+
  line("M55 37Q80 31 105 37M50 19 65 27 80 6 95 27 110 19",pearl,2)+
  jewel(80,25,.83,true)+glint(28,48,7)+glint(105,36,6)+glint(82,110,5);
save("kingSlayer",3,eclipse,palette);
