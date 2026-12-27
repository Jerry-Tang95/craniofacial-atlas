import {details,procedures} from './content.js'

// Render the same teaching copy as static HTML. It can be read without
// JavaScript or WebGL, and the printed page never needs a canvas or a photo.
const escape=text=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
function anatomy([name,en,body,note]){
 return '<section><h3>'+escape(name)+' <small>'+escape(en)+'</small></h3><p>'+escape(body)+'</p><p>'+escape(note)+'</p></section>'
}
function procedure({title,en,intro,steps,risk}){
 const items=steps.map(([heading,body])=>'<li><b>'+escape(heading)+'</b>　'+escape(body)+'</li>')
 return '<section><h3>'+escape(title)+' <small>'+escape(en)+'</small></h3><p>'+escape(intro)+'</p><ol>'+items.join('')+'</ol><p class="caution"><b>风险提示</b>　'+escape(risk)+'</p></section>'
}
export function lesson(){
 return `<article id="lesson" aria-labelledby="lessonTitle" tabindex="-1">
  <div id="lessonActions">
   <div class="lessonRow"><h1 id="lessonTitle">颌面图谱 · 文字讲义</h1><button id="lessonPrint">打印</button><button id="lessonBack">返回三维</button></div>
   <div class="lessonRow"><input id="lessonSearch" type="search" aria-label="搜索讲义全文" placeholder="搜索讲义全文" autocomplete="off"><select id="lessonType" aria-label="讲义章节"><option value="">全部章节</option><option value="anatomy">解剖结构</option><option value="surgery">手术讲解</option></select><span id="lessonCount" role="status"></span></div>
  </div>
  <div class="lessonText">
   <p id="lessonReason" role="status" hidden></p>
   <p>解剖与手术教学示意 · 个体情况存在差异，不能用于诊断或预测手术效果。</p>
   <p id="lessonEmpty" hidden>没有匹配的条目。请更换关键词或选择全部章节。</p>
   <div data-chapter="anatomy"><h2>解剖结构</h2>${Object.values(details).map(anatomy).join('')}</div>
   <div data-chapter="surgery"><h2>手术讲解</h2>${procedures.map(procedure).join('')}</div>
   <p>颌面图谱 · 模型来源 BodyParts3D © DBCLS · OMF Atlas · 改编 / CC BY 4.0</p>
  </div>
 </article>`
}
