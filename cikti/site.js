/* KOVA — kaydırdıkça kalabalığın arasından sahneye yürütür. JS yoksa sahneler alt alta durur. */
(function(){
  // Aynı betik Worker içinde yalnız çözme bölümünü çalıştırır.
  async function coz(blob,w,h){
    var im,varsayilan=false;
    try{
      im=await createImageBitmap(blob,{resizeWidth:w,resizeHeight:h,
        imageOrientation:'from-image',colorSpaceConversion:'default',premultiplyAlpha:'premultiply'});
    }catch(e){
      console.warn('Seçeneksiz bitmap deneniyor',e);
      im=await createImageBitmap(blob);varsayilan=true;
    }
    // Bazı sürümler resize seçeneklerini sessizce yok sayıyor.
    if(!varsayilan&&im.width<=w&&im.height<=h)return {im:im};
    // Seçeneksiz çözmede 2D yüzey alfa çarpımını da kesinleştirir.
    if(typeof OffscreenCanvas==='undefined')return {im:im,ham:true};
    try{
      var c=new OffscreenCanvas(w,h);
      c.getContext('2d').drawImage(im,0,0,w,h);
      return {im:c.transferToImageBitmap()};
    }finally{im.close()}
  }
  if(typeof document==='undefined'){
    self.onmessage=async function(e){
      var a=e.data,sonuc;
      try{
        sonuc=await coz(a.blob,a.w,a.h);
        sonuc.id=a.id;
        self.postMessage(sonuc,[sonuc.im]);
      }catch(err){
        if(sonuc)sonuc.im.close();
        self.postMessage({id:a.id,hata:String(err)});
      }
    };
    return;
  }
  var isci=null,isler=new Map(),numara=0,betik=document.currentScript&&document.currentScript.src;
  function isciKapat(e){
    console.warn('Çözme işçisi kullanılamıyor',e);
    if(isci)isci.terminate();
    isci=false;
    isler.forEach(function(is){is.reject(e)});isler.clear();
  }
  async function bitmap(blob,w,h){
    if(isci===null&&window.Worker&&betik){
      try{
        isci=new Worker(betik);
        isci.onerror=isci.onmessageerror=isciKapat;
        isci.onmessage=function(e){
          var a=e.data,is=isler.get(a.id);
          isler.delete(a.id);
          if(a.im)is.resolve(a);else is.reject(a.hata);
        };
      }catch(e){isciKapat(e)}
    }
    var sonuc;
    if(isci){
      var id=++numara;
      try{
        sonuc=await new Promise(function(resolve,reject){
          isler.set(id,{resolve:resolve,reject:reject});
          isci.postMessage({id:id,blob:blob,w:w,h:h});
        });
      }catch(e){isler.delete(id);console.warn('Pencerede bitmap deneniyor',e)}
    }
    if(!sonuc)sonuc=await coz(blob,w,h);
    if(!sonuc.ham)return sonuc.im;
    try{return kucult(sonuc.im,w,h)}finally{sonuc.im.close()}
  }
  var kok=document.documentElement, az=matchMedia('(prefers-reduced-motion: reduce), (max-height: 479px)'); /* hareket istemeyene ve yan tutulan telefona yürüyüş yok */
  kok.classList.add('js');
  var $=function(s,k){return (k||document).querySelector(s)}, $$=function(s,k){return [].slice.call((k||document).querySelectorAll(s))};

  /* Sabit tuval. Fotoğraf, başlık ve ön plan aynı CSS koordinatlarında örneklenir.
     Masada saydam piksel, tuvalin arkasındaki gerçek HTML'yi gösterir. */
  var sahneler=$$('.sahne').map(function(el,i){
    var s={el:el,kare:$('.kare',el),yer:el.dataset.yer,perde:$('.perde',el),
      pen:$('.pencere',el),kim:$('.kimlik',el),derin:$$('.derin',el),img:$$('img',el),
      satir:$$('.ad span',el),doku:[],u:new Float32Array(36),i:i};
    s.satir.forEach(function(t){t.appendChild(document.createElement('i'))});
    return s;
  });
  var SON=sahneler.length-1, ben=$('#ben'), yerYazi=$('#yer'), isik=$('.isiklar');
  var masaSahne=sahneler.find(function(s){return s.pen}),serit=$('.tepe');
  var W,L,dpr,ust,tuval,gl,program,yerler,bos,yuruyor=false,bozuk=false;
  var su=-1,y=0,hedef=0,raf=0,zaman=0,hx=0,hy=0,fx=0,fy=0;
  var sik=function(x){return Math.max(0,Math.min(1,x))};
  function ara(p,a,b){p=sik((p-a)/(b-a));return p*p*(3-2*p)}
  function yaz(el,ad,deger){
    if(!el)return;
    var once=el._stil||(el._stil={});
    if(once[ad]!==deger){once[ad]=deger;el.style[ad]=deger}
  }
  function sinif(el,ad,ac){
    if(el.classList.contains(ad)!==ac)el.classList.toggle(ad,ac);
  }

  function glDenetle(islem){
    var hata=gl.getError();
    if(hata!==gl.NO_ERROR)throw new Error(islem+' (WebGL 0x'+hata.toString(16)+')');
  }
  function baslat(){
    tuval=document.createElement('canvas');
    tuval.className='salon';tuval.setAttribute('aria-hidden','true');
    tuval.addEventListener('webglcontextlost',function(){yedek(new Error('WebGL bağlamı kayboldu'))});
    gl=tuval.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:false,depth:false,stencil:false,powerPreference:'low-power'});
    if(!gl)throw new Error('WebGL yok');
    program=gl.createProgram();
    function ekle(t,kod){
      var sh=gl.createShader(t);
      gl.shaderSource(sh,kod);gl.compileShader(sh);gl.attachShader(program,sh);
      return sh;
    }
    var v=ekle(gl.VERTEX_SHADER,`
      attribute vec2 pos;
      varying highp vec2 uv;
      void main(){
        gl_Position=vec4(pos,0.,1.);
        uv=vec2(.5)+pos*vec2(.5,-.5);
      }`);
    var f=ekle(gl.FRAGMENT_SHADER,`
      precision highp float;
      varying highp vec2 uv;
      uniform sampler2D a0,a1,a2,b0,b1,b2;
      uniform vec4 a[9],b[9];
      uniform vec4 ekran; // width, height, radius, flash
      uniform vec2 parlak; // intensity, distance to farthest corner
      vec4 oku(sampler2D resim,vec2 p,vec4 kutu){
        vec2 t=(p-kutu.xy)*kutu.zw;
        if(min(t.x,t.y)<0. || max(t.x,t.y)>1.)return vec4(0.);
        return texture2D(resim,t);
      }
      vec4 sahne(sampler2D arka,sampler2D ad,sampler2D onFoto,vec4 s[9],vec2 p){
        if(s[7].w<0.)return vec4(0.);
        vec2 m=s[6].xy;
        vec2 q=m+(p-m-s[3].xy)*s[3].z;
        vec2 t=(q-s[0].xy)*s[0].zw;
        vec4 kat=oku(arka,q,s[0]);
        if(s[4].w>0.){
          // Dikey Pentagram: aynı dokunun tribünlerini 5 kat büyüt.
          if(t.y<.22){
            vec4 tribun=texture2D(arka,vec2(.4,.192)+t*.2)*clamp(1.+t.y/.96,0.,1.);
            kat=mix(tribun,kat,clamp((t.y-.04)/.18,0.,1.));
          }
          kat*=clamp((1.-t.y)/.24,0.,1.);
        }else if(s[7].w>0.)kat*=clamp(t.y/s[7].w,0.,1.);
        if(s[3].w>0.)kat*=clamp(min(t.x/.14,(1.-t.x)/.26),0.,1.);
        vec3 renk=kat.rgb+s[7].rgb*(1.-kat.a);
        float h=clamp(q.y/min(ekran.y*.26,240.),0.,1.);
        if(q.y>=0. && q.x>=0. && q.x<=ekran.x)
          renk=mix(renk,vec3(4.,2.,10.)/255.,min(.8-.75*h,(1.-h)*.833333));
        vec4 yazi=oku(ad,m+(p-m-s[4].xy)*s[4].z,s[1]);
        renk=mix(renk,s[8].rgb,yazi.a);
        vec2 onKonum=m+(p-m-s[5].xy)*s[5].z;
        vec4 kisi=oku(onFoto,onKonum,s[2]);
        if(s[4].w>0.)kisi*=clamp((1.-(onKonum.y-s[2].y)*s[2].w)/.32,0.,1.);
        return vec4(kisi.rgb+renk*(1.-kisi.a),1.);
      }
      void main(){
        vec2 p=uv*ekran.xy;
        float d=distance(p,a[6].xy);
        float k=ekran.z>0.?1.-smoothstep(.62*ekran.z,ekran.z,d):0.;
        vec4 c=vec4(0.);
        if(k<1.){
          c=sahne(a0,a1,a2,a,p);
          if(parlak.x>0. && p.x>=a[6].z && p.y<=a[6].w){
            float r=d/parlak.y;
            vec4 isik=vec4(a[8].rgb,1.);
            vec4 l=r<.14?mix(vec4(1.),isik*.8,r/.14):
              isik*(r<.34?.8-2.5*(r-.14):max(0.,.64-r));
            l*=parlak.x;
            c=l+c*(1.-l.a);
          }
          c=mix(c,vec4(230.,239.,228.,255.)/255.,ekran.w);
        }
        if(k>0.){
          vec2 q=(p-.5*ekran.xy)*b[8].w+.5*ekran.xy;
          c=mix(c,sahne(b0,b1,b2,b,q),k);
        }
        gl_FragColor=c;
      }`);
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)){
      if(!gl.getShaderParameter(v,gl.COMPILE_STATUS))throw new Error('Tepe gölgelendiricisi: '+gl.getShaderInfoLog(v));
      if(!gl.getShaderParameter(f,gl.COMPILE_STATUS))throw new Error('Piksel gölgelendiricisi: '+gl.getShaderInfoLog(f));
      throw new Error('WebGL programı bağlanamadı: '+gl.getProgramInfoLog(program));
    }
    gl.deleteShader(v);gl.deleteShader(f);gl.useProgram(program);
    var buffer=gl.createBuffer(),pos=gl.getAttribLocation(program,'pos');
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
    gl.enableVertexAttribArray(pos);gl.vertexAttribPointer(pos,2,gl.FLOAT,false,0,0);
    function konum(n){
      var yer=gl.getUniformLocation(program,n);
      if(yer===null)throw new Error('WebGL uniform bulunamadı: '+n);
      return yer;
    }
    yerler=['a[0]','b[0]','ekran','parlak'].map(konum);
    ['a0','a1','a2','b0','b1','b2'].forEach(function(n,i){gl.uniform1i(konum(n),i)});
    // uv.y üst kenarda zaten sıfır. Fotoğraf ve yazı aynı yönde yüklenir.
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
    glDenetle('WebGL kurulumu');
    bos=doku(document.createElement('canvas'));
    for(var i=1;i<6;i++){
      gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,bos);
    }
    $('.yol').appendChild(tuval);
  }
  function doku(im){
    var t=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,t);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    try{
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,im);
      glDenetle('Doku aktarımı');
    }catch(e){gl.deleteTexture(t);throw e}
    return t;
  }
  function renk(hex){
    var kod=hex.trim().slice(1);
    if(kod.length===3)kod=kod.replace(/./g,'$&$&');
    var n=parseInt(kod,16);
    return [(n>>16)/255,((n>>8)&255)/255,(n&255)/255];
  }
  function kutu(s,i,x,y,w,h){s.u.set([x,y,1/w,1/h],4*i)}
  function olc(s){
    var css=getComputedStyle(s.el),dar=matchMedia('(max-aspect-ratio:1333/1000)').matches;
    var x=0,h=L,mx,my;
    if(s.pen){
      x=s.pen.offsetLeft;h=s.pen.offsetHeight;
      var foto=s.img[0], bursa=foto&&foto.classList.contains('bursa');
      if(bursa){
        // Soldaki gümüş kıyafetin yansıması (552, 595).
        mx=x+s.pen.clientWidth/2+foto.offsetWidth*(552/1920-.5);
        my=foto.offsetTop+foto.offsetHeight*595/1357;
      }else{
        mx=x+W*parseFloat(css.getPropertyValue('--lx'));my=L*parseFloat(css.getPropertyValue('--ly'));
      }
      s.derin[0].style.transformOrigin=bursa?(mx-x)+'px '+my+'px':'';
    }else{
      var merkez=getComputedStyle(s.derin[0]).transformOrigin.split(' ');
      mx=parseFloat(merkez[0]);my=parseFloat(merkez[1]);
      s.img.forEach(function(im,i){
        var c=getComputedStyle(im);
        kutu(s,i*2,parseFloat(c.left),parseFloat(c.top),parseFloat(c.width),parseFloat(c.height));
      });
    }
    s.uzak=Math.hypot(Math.max(Math.abs(mx-x),Math.abs(W-mx)),Math.max(Math.abs(my),Math.abs(h-my)));
    s.cap=Math.max(1.8*Math.max(W,L),Math.hypot(Math.max(Math.abs(mx),Math.abs(W-mx)),Math.max(Math.abs(my),Math.abs(L-my)))/.61);
    s.u.set([mx,my,x,h],24);
    s.u.set(renk(css.getPropertyValue('--zemin')),28);
    s.u[31]=s.pen ? -1 : dar ? (s.el.id==='bariyer' ? .06 : s.i===SON ? .16 : 0) : 0;
    s.u[15]=!dar&&s.el.id==='foto'?1:0;
    s.u[19]=Number(css.getPropertyValue('--tribun'))||0;
    s.u.set(renk(css.getPropertyValue('--isik')),32);
    s.hiz=s.derin.map(function(el){return +el.dataset.hiz});
    s.dus=s.derin.map(function(el){return !!el.dataset.dus});
  }
  /* Başlıkları yalnız font ya da ekran değiştiğinde yeniden hazırla.
     Satırdaki boş i öğesi gerçek yazı taban çizgisini verir. */
  function satirlariOlc(s){
    var satir=s.satir.filter(function(t){return t.offsetWidth}),boy=parseFloat(getComputedStyle(s.satir[0]).fontSize);
    var sol=Math.min.apply(null,satir.map(function(t){return t.offsetLeft}))-6;
    var ust=Math.min.apply(null,satir.map(function(t){return t.offsetTop}))-boy*.2;
    var w=Math.max.apply(null,satir.map(function(t){return t.offsetLeft+t.offsetWidth}))-sol+6;
    var h=Math.max.apply(null,satir.map(function(t){return t.offsetTop+t.offsetHeight}))-ust+boy*.2;
    s.metin={sol:sol,ust:ust,w:w,h:h,boy:boy,satir:satir.map(function(t){
      return [t.textContent,t.offsetLeft-sol,t.offsetTop+t.firstElementChild.offsetTop-ust];
    })};
  }
  function baslik(s){
    var m=s.metin,c=document.createElement('canvas'),r=Math.min(dpr,2048/Math.max(m.w,m.h),tuval.width/m.w,tuval.height/m.h);
    c.width=Math.ceil(m.w*r);c.height=Math.ceil(m.h*r);
    var ctx=c.getContext('2d');
    ctx.scale(r,r);ctx.font=m.boy+'px Anton,Impact,sans-serif';
    m.satir.forEach(function(t){ctx.fillText(t[0],t[1],t[2])});
    return {im:c,kutu:[m.sol,m.ust,c.width/r,c.height/r]};
  }
  var kuyruk=[],aktarma=0,parmak=false,nesil=0;
  function kucult(im,w,h){
    var c=document.createElement('canvas');c.width=w;c.height=h;
    c.getContext('2d').drawImage(im,0,0,w,h);
    return c;
  }
  function at(im){
    if(im.close)im.close();
    else if(im.getContext)im.width=im.height=1;
  }
  function ekleDoku(s,i,kaynak){
    kuyruk.push({s:s,i:i,k:kaynak});
    if(!aktarma)aktarma=requestAnimationFrame(aktar);
  }
  function aktar(){
    aktarma=0;
    if(!yuruyor||!kuyruk.length)return;
    var j=kuyruk.findIndex(function(a){return a.s.i===su});
    if(j<0&&parmak){
      j=kuyruk.findIndex(function(a){return a.s.i===su+1&&y/L-su>.25});
      if(j<0)return; // parmak kalkınca ya da sahne yaklaşınca uyanır
    }
    var a=kuyruk.splice(Math.max(0,j),1)[0],s=a.s,k=a.k;
    try{
      var t=doku(k.im);
      if(a.i===1){
        if(s.baslik)gl.deleteTexture(s.baslik);
        s.baslik=t;kutu(s,1,...k.kutu);
      }else s.doku[a.i]=t;
      if(hazirMi(s)&&(s.i===su||s.i===su+1))iste();
    }catch(e){
      if(k.im.close&&!gl.isContextLost()){
        console.warn('Bitmap tuval üzerinden aktarılacak',e);
        try{kuyruk.unshift({s:s,i:a.i,k:{im:kucult(k.im,k.im.width,k.im.height)}})}
        catch(err){yedek(err)}
      }else yedek(e);
    }
    finally{at(k.im)}
    if(kuyruk.length)aktarma=requestAnimationFrame(aktar);
  }
  function bosluk(fn){
    if(window.requestIdleCallback)requestIdleCallback(fn,{timeout:180});
    else setTimeout(fn,16);
  }
  function basliklar(){
    var no=++nesil,liste=sahneler.filter(function(s){return !s.pen});
    kuyruk=kuyruk.filter(function(a){if(a.i!==1)return true;at(a.k.im);return false});
    function siradaki(){
      if(!yuruyor||no!==nesil)return;
      var j=liste.findIndex(function(s){return s.i===su});
      if(j<0)j=liste.findIndex(function(s){return s.i===su+1});
      var s=liste.splice(Math.max(j,0),1)[0];
      try{ekleDoku(s,1,baslik(s))}catch(e){yedek(e);return}
      if(liste.length)bosluk(siradaki);
    }
    bosluk(siradaki);
  }
  function hazirMi(s){return !!(s.pen||s.doku[0]&&s.baslik&&s.doku[2])}
  var saydam='data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';
  function kaydet(im){
    if(!im.asil)im.asil={src:im.getAttribute('src'),set:im.getAttribute('srcset'),loading:im.loading};
  }
  function kapat(im){
    kaydet(im);
    if(im.src===saydam)return;
    im.removeAttribute('srcset');im.src=saydam;
  }
  function geri(im){
    if(!im.asil)return;
    im.loading=im.asil.loading;
    im.srcset=im.asil.set||'';
    if(im.asil.src)im.src=im.asil.src;else im.removeAttribute('src');
  }
  function birak(s){
    if(s.bilet&&s.bilet.abort)s.bilet.abort();
    s.bilet=null;
    kuyruk=kuyruk.filter(function(a){if(a.s!==s||a.i===1)return true;at(a.k.im);return false});
    s.doku.forEach(function(t){gl.deleteTexture(t)});s.doku=[];
    s.img.forEach(kapat);
  }
  // Bağlantı bir an koparsa fotoğraf iki kez daha istenir; yoksa bütün yürüyüş kapanıyordu.
  async function indir(yol,sinyal){
    for(var i=0;;i++){
      try{
        var cevap=await fetch(yol,{signal:sinyal});
        if(!cevap.ok)throw new Error(yol+' '+cevap.status);
        return await cevap.blob();
      }catch(e){
        if(i===2||sinyal&&sinyal.aborted)throw e;
        await new Promise(function(r){setTimeout(r,400*(i+1))});
      }
    }
  }
  async function fotograf(s,im,i,bilet){
    var aday=im.asil.set.split(',').map(function(v){return v.trim().split(/\s+/)});
    var en=Math.min(1440,dpr/s.u[2]);
    var sec=aday.find(function(a){return parseInt(a[1])>=en*.92})||aday[aday.length-1];
    var yol=sec[0],oran=s.u[2]/s.u[4*i+2];
    var enSiniri=parseInt(sec[1])*oran,boySiniri=enSiniri*s.u[4*i+2]/s.u[4*i+3];
    if(W<=600){
      yol=aday[0][0].replace('-960.webp',i?'-tel.webp':'-tel.jpg');
      var r=Math.min(768/parseInt(sec[1]),1100/boySiniri);
      enSiniri*=r;boySiniri*=r;
    }
    var w=Math.round(Math.min(tuval.width,dpr/s.u[4*i+2],enSiniri));
    var h=Math.round(Math.min(tuval.height,dpr/s.u[4*i+3],boySiniri));
    var kaynak;
    try{
      if(!window.createImageBitmap)throw new Error('ImageBitmap yok');
      var blob=await indir(yol,bilet.signal);
      if(s.bilet!==bilet)return;
      kaynak=await bitmap(blob,w,h);
    }catch(e){
      if(s.bilet!==bilet)return;
      console.warn('HTML fotoğrafı deneniyor',e);
      var foto=new Image();
      foto.decoding='async';
      await new Promise(function(resolve,reject){
        foto.onload=resolve;foto.onerror=reject;foto.src=yol;
      });
      if(foto.decode)await foto.decode();
      if(s.bilet!==bilet)return;
      kaynak=kucult(foto,w,h);
    }
    if(s.bilet!==bilet){at(kaynak);return}
    ekleDoku(s,i,{im:kaynak});
  }
  function hazirla(s){
    if(s.bilet)return;
    var bilet=s.bilet=window.AbortController?new AbortController():{};
    s.img.forEach(function(im,i){
      kaydet(im);
      if(s.pen){
        im.loading='eager';
        var en=im.classList.contains('bursa')?im.offsetWidth*dpr:Math.min(1280,(W-s.u[26])*dpr);
        var aday=im.asil.set.split(',').map(function(v){return v.trim().split(/\s+/)});
        im.src=(aday.find(function(a){return parseInt(a[1])>=en*.92})||aday[aday.length-1])[0];
        im.removeAttribute('srcset');return;
      }
      fotograf(s,im,i*2,bilet).catch(function(e){if(s.bilet===bilet)yedek(e)});
    });
  }
  function pencere(i){
    var ilk=Math.max(0,Math.min(SON-2,i-1));
    sahneler.forEach(function(s){if(s.bilet&&(s.i<ilk||s.i>ilk+2))birak(s)});
    hazirla(sahneler[i]);
    for(var j=ilk;j<=ilk+2;j++)hazirla(sahneler[j]);
  }
  function bagla(s,k,p,giris){
    var u=s.u,it=p*p*(1.6-.6*p),adim=Math.sin(p*Math.PI*5)*Math.sin(p*Math.PI);
    for(var j=0;j<3;j++){
      gl.activeTexture(gl.TEXTURE0+k*3+j);
      gl.bindTexture(gl.TEXTURE_2D,(j===1?s.baslik:s.doku[j])||bos);
      if(!s.hiz[j])continue;
      var h=s.hiz[j],o=12+j*4;
      u[o]=-fx*h*9*giris;
      u[o+1]=(adim*7-fy*5*giris+(s.dus[j]?it*L*.42:0))*h;
      u[o+2]=1/(1+it*h);
    }
    if(s.pen){
      yaz(s.derin[0],'transform','translate('+u[12].toFixed(2)+'px,'+u[13].toFixed(2)+'px) scale('+(1/u[14]).toFixed(4)+')');
      yaz(s.kim,'opacity',String(1-ara(p,.12,.36)));
    }
    u[35]=k?1/(.84+.16*ara(giris,.3,.62)):1;
    gl.uniform4fv(yerler[k],u);
  }
  var ilkCizim=true,gorunen=-1,gecici=null;
  function ciz(){
    var i=Math.min(SON,Math.floor(y/L)),p=sik((y-i*L)/(i===SON ? .75*L : L));
    var s=sahneler[i],n=sahneler[i+1],son=i===SON;
    var tepe=ust-y,bitti=tepe<70||son&&p>.45;
    if(i!==su){su=i;pencere(i)}
    if(kuyruk.length&&!aktarma&&(!parmak||!hazirMi(s)||(p>.25&&n&&!hazirMi(n))))aktarma=requestAnimationFrame(aktar);
    var cik=son&&p>=.95,bekle=!cik&&!hazirMi(s);
    // Doku beklerken yalnız hedefin zemini ve HTML başlığı görünsün.
    if(gecici&&(!bekle||gecici!==s)){
      gecici.kare.classList.remove('yukleniyor');
      gecici=null;
    }
    if(bekle&&!gecici){
      gecici=s;s.kare.classList.add('yukleniyor');
    }
    if(i!==gorunen){
      sahneler.forEach(function(t){
        sinif(t.kare,'etkin',t===s||t===n);
        if(t!==s&&t!==n)sinif(t.kare,'dokun',false);
      });
      gorunen=i;
    }
    yaz(tuval,'display',cik||bekle?'none':'');
    sinif(serit,'gitti',tepe<-90);sinif(serit,'gunduz',bitti);
    var ad=bitti?'çıkış':(p>.5&&n?n:s).yer;
    if(yerYazi.textContent!==ad)yerYazi.textContent=ad;
    yaz(ben,'transform','translateY('+(95-sik(y/(SON*L))*85).toFixed(1)+'%)');
    var opaklik=1-ara(p,.12,.36);
    sinif(s.kare,'dokun',opaklik>=.4);
    yaz(s.perde,'opacity',String(opaklik));
    var hazir=!bekle&&n&&hazirMi(n);
    if(!son){
      sinif(n.kare,'dokun',!!hazir&&p>=.78);
      yaz(n.perde,'opacity',String(hazir?ara(p,.5,.78):0));
    }
    if(cik||bekle)return;
    var r=hazir?ara(p,.36,1)*s.cap:0;
    bagla(s,0,p,1);
    if(r>0)bagla(n,1,0,p);
    gl.uniform4f(yerler[2],W,L,r,son?ara(p,.18,.58):0);
    gl.uniform2f(yerler[3],son?0:.9*Math.sin(Math.PI*sik((p-.16)/.66)),s.uzak);
    gl.drawArrays(gl.TRIANGLES,0,3);
    if(ilkCizim){glDenetle('İlk çizim');ilkCizim=false}
    yaz(tuval,'opacity',String(son?1-ara(p,.6,.95):1));
  }

  /* Gerçek kaydırma bağlantı ve klavye için korunur. Yalnız görüntü hedefi izler. */
  function iste(){if(yuruyor&&!raf)raf=requestAnimationFrame(adim)}
  function adim(t){
    raf=0;
    if(!yuruyor)return;
    var dt=zaman?Math.max(1,t-zaman):1000/60;
    zaman=t;
    var fark=hedef-y;
    y=Math.abs(fark)>L||Math.abs(fark)<.25?hedef:y+fark*(1-Math.exp(-dt/46));
    var a=1-Math.exp(-dt/115);
    fx+=(hx-fx)*a;fy+=(hy-fy)*a;
    if(Math.abs(hx-fx)+Math.abs(hy-fy)<.005){fx=hx;fy=hy}
    try{ciz()}catch(e){yedek(e);return}
    if(y!==hedef||fx!==hx||fy!==hy)iste();else zaman=0;
  }
  function temizle(){
    nesil++;cancelAnimationFrame(aktarma);aktarma=0;
    kuyruk.forEach(function(a){at(a.k.im)});kuyruk=[];
    gorunen=-1;gecici=null;
    sahneler.forEach(function(s){
      if(s.bilet)birak(s);
      if(s.baslik){gl.deleteTexture(s.baslik);s.baslik=null}
      s.kare.classList.remove('etkin','dokun','yukleniyor');
    });
  }
  function durdur(){
    yuruyor=false;cancelAnimationFrame(raf);raf=zaman=0;su=-1;
    temizle();kok.classList.remove('yuru');serit.classList.remove('gunduz','gitti');
    if(tuval)tuval.remove();
    sahneler.forEach(function(s){
      s.img.forEach(geri);yaz(s.perde,'opacity','');yaz(s.kim,'opacity','');
      if(s.pen)yaz(s.derin[0],'transform','');
    });
  }
  function yedek(e){
    console.warn('KOVA yürüyüşü kapatıldı',e);bozuk=true;durdur();
  }
  // Yatay HTML düzeninde sahnelerin en az 520 px olması nedeniyle gerçek boyu ölç.
  var konum=0;
  function yerlestir(koru){
    L=sahneler[0].kare.getBoundingClientRect().height;
    if(koru)scrollTo({top:Math.round(konum*L),behavior:'instant'});
    konum=Math.max(0,scrollY)/L;
  }
  function kur(koru){
    if(az.matches||bozuk){durdur();yerlestir(koru);return}
    try{
      sahneler.forEach(function(s){s.img.forEach(kapat)});
      kok.classList.add('yuru');
      if(!gl)baslat();else if(!tuval.isConnected)$('.yol').appendChild(tuval);
      temizle();
      yuruyor=true;
      W=sahneler[0].kare.clientWidth;yerlestir(koru);
      ust=isik.getBoundingClientRect().top+scrollY;
      dpr=Math.min(devicePixelRatio,W<=600?1.6:1.5,Math.sqrt((W<=600?600000:1600000)/(W*L)),3000/Math.max(W,L));
      tuval.width=Math.round(W*dpr);tuval.height=Math.round(L*dpr);
      gl.viewport(0,0,tuval.width,tuval.height);
      sahneler.forEach(function(s){olc(s);if(!s.pen)satirlariOlc(s)});
      su=-1;y=hedef=Math.max(0,scrollY);ciz();basliklar();
    }catch(e){yedek(e)}
  }
  addEventListener('touchstart',function(){parmak=true},{passive:true});
  function kaldir(e){
    parmak=e.touches.length>0;
    if(!parmak&&kuyruk.length&&!aktarma)aktarma=requestAnimationFrame(aktar);
  }
  addEventListener('touchend',kaldir,{passive:true});
  addEventListener('touchcancel',kaldir,{passive:true});
  addEventListener('scroll',function(){
    if(innerWidth!==gen)return;
    konum=Math.max(0,scrollY)/L;
    if(!yuruyor)return;
    hedef=Math.max(0,scrollY);iste();
  },{passive:true});
  var gen=innerWidth,yuk=innerHeight;
  function boyutDegisti(){
    if(innerWidth===gen&&yuruyor===!(az.matches||bozuk)&&
      (innerHeight===yuk||Math.abs(innerHeight-yuk)<120&&'ontouchstart' in window))return;
    gen=innerWidth;yuk=innerHeight;kur(true);
  }
  addEventListener('resize',boyutDegisti);
  if(az.addEventListener)az.addEventListener('change',boyutDegisti);
  else az.addListener(boyutDegisti);
  function fontHazir(){
    if(!yuruyor)return;
    if(parmak||y!==hedef){setTimeout(fontHazir,100);return}
    try{
      sahneler.forEach(function(s){
        if(s.pen)return;
        satirlariOlc(s);
      });
      olc(masaSahne);basliklar();iste();
    }catch(e){yedek(e)}
  }
  if(document.fonts)document.fonts.ready.then(function(){bosluk(fontHazir)});
  $('.adim').addEventListener('click',function(e){
    if(yuruyor){e.preventDefault();scrollTo({top:L,behavior:'smooth'})}
  });
  document.addEventListener('focusin',function(e){
    var el=e.target.closest('.sahne');
    if(!el||!yuruyor||!e.target.matches(':focus-visible'))return;
    var s=sahneler.find(function(s){return s.el===el});
    y=hedef=s.i*L;scrollTo({top:y,behavior:'instant'});iste();
  });
  if(matchMedia('(hover:hover) and (pointer:fine)').matches){
    addEventListener('pointermove',function(e){
      if(!yuruyor||e.pointerType==='touch'||y>=ust)return;
      hx=e.clientX/W*2-1;hy=e.clientY/L*2-1;iste();
    },{passive:true});
  }

  /* ---- kova ---- */
  var kova=[], git=$('#kovan'), geceler=$$('.gece');
  var sade=function(t){return t.trim().toLocaleLowerCase('tr')};
  /* Her şehirde bugünün konserleri; bugün yoksa o şehrin sıradaki ilk konseri. Gün, Türkiye günüdür. */
  var iso=new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Istanbul'}), gelecek={};
  geceler.forEach(function(g){
    var gun=$('time',g).dateTime, s=g.dataset.sehir;
    g.hidden=true;
    if(gun<iso)return;
    var v=gelecek[s];
    if(!v||gun<v[0].gun)gelecek[s]=[{gun:gun,el:g}];
    else if(gun===v[0].gun)v.push({gun:gun,el:g});
  });
  Object.keys(gelecek).forEach(function(s){
    var v=gelecek[s];(v[0].gun===iso?v:v.slice(0,1)).forEach(function(k){k.el.hidden=false});
  });
  geceler=geceler.filter(function(g){return !g.hidden});
  if(!geceler.length&&$('.bos'))$('.bos').hidden=false;
  function yenile(){
    git.textContent=kova.length?'Kovanda '+kova.length:'Konserler';
    $$('.at').forEach(function(b){var v=kova.indexOf(b.dataset.ad)>-1;b.setAttribute('aria-pressed',v);b.textContent=v?'Kovanda':'Kovana at'});
    $$('.kim button').forEach(function(b){b.classList.toggle('var',kova.indexOf(b.textContent)>-1)});
    geceler.forEach(function(g){
      var v=kova.some(function(a){return sade(a)===sade($('h3',g).textContent)}), e=$('.sende',g);
      if(v&&!e){e=document.createElement('span');e.className='sende';e.textContent='Kovanda';g.lastElementChild.appendChild(document.createElement('br'));g.lastElementChild.appendChild(e)}
      if(!v&&e){e.previousSibling.remove();e.remove()}
    });
  }
  document.addEventListener('click',function(e){
    var b=e.target.closest('.at'); if(!b)return; var i=kova.indexOf(b.dataset.ad);
    if(i>-1)kova.splice(i,1);else kova.push(b.dataset.ad); yenile();
  });

  /* ---- ışık masası ---- */
  var masa=masaSahne.el, pen=masaSahne.pen, huzme=$('.huzme',masa), sira=0, simdi=$('img',pen), bursaBoyut=simdi.sizes, bursaAlt=simdi.alt;
  /* ad, künye ve fotoğraf hep birlikte değişir; fotoğraf yoksa sanatçı renkli ışıkla durur */
  function goster(ad,d,im){
    var y=$('.kimlik strong',pen), k=$('.kunye',pen);
    if(im){im.classList.add('soluk');huzme.before(im)}
    if(simdi)simdi.parentNode.removeChild(simdi);
    simdi=im||null;
    masaSahne.img=im?[im]:[];
    if(im&&yuruyor&&!masaSahne.bilet)kapat(im);
    masa.style.setProperty('--isik',d.isik);
    y.textContent=ad; y.className=ad.length>14?'uzun':''; $('.at',pen).dataset.ad=ad;
    k.hidden=!im; huzme.classList.toggle('acik',!im);
    if(im){k.href='fotograflar/#'+d.id;k.textContent='Fotoğraf: '+d.kunye}
    yenile();
    if(yuruyor){
      olc(masaSahne);iste();
    }
  }
  $$('.kim li').forEach(function(li,i){
    var ad=li.textContent, b=document.createElement('button');b.type='button';b.textContent=ad;b.setAttribute('aria-pressed',!i);li.textContent='';li.appendChild(b);
    b.addEventListener('click',function(){
      var d=li.dataset, no=++sira, w, im, bekle; $$('.kim button').forEach(function(x){x.setAttribute('aria-pressed',x===b)});
      if(!d.foto){goster(ad,d);return}
      if(simdi&&$('.kimlik strong',pen).textContent===ad)return;
      /* fotoğraf hemen gelmezse yeni ad renkli ışıkla görünür, eski fotoğraf kalkar */
      bekle=setTimeout(function(){if(no===sira)goster(ad,d)},140);
      var bitir=function(foto){
        clearTimeout(bekle);im.onload=im.onerror=null;
        if(no===sira)goster(ad,d,foto);
      };
      im=new Image();w=d.w.split(',');im.alt=ad+' sahnede';im.style.setProperty('--op',d.op);im.sizes='(min-aspect-ratio: 4/3) 62vw, 100vw';
      if(d.id==='manifest-1'){
        im.className='bursa';im.alt=bursaAlt;im.sizes=bursaBoyut;
      }
      im.onload=function(){(im.decode?im.decode():Promise.resolve()).then(function(){bitir(im)},function(){bitir()})};
      var tekrar=0;
      im.onerror=function(){
        if(tekrar++===2||no!==sira){bitir();return}
        setTimeout(function(){var set=im.srcset;im.srcset='';im.srcset=set},400*tekrar);
      };
      im.srcset=w.map(function(x){return 'foto/'+d.foto+'-'+x+'.webp '+x+'w'}).join();
    });
  });
  yenile();
  kur();
})();
