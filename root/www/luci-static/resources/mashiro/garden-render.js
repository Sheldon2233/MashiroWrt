// Three instanced botanical batches, a real depth buffer, and a bounded RGB/depth
// pyramid. Only one uniform block changes per frame. No renderer samples the DOM.
const skyUrl=name=>{const u=new URL(name,import.meta.url);u.search=new URL(import.meta.url).search;return u.href;};
async function loadSkyBitmaps(flip=false,onSky){
    const opt=flip?{imageOrientation:'flipY'}:undefined;
    const one=async name=>{try{
        const r=await fetch(skyUrl(name));if(!r.ok)return null;
        const blob=await r.blob();
        if(name==='sky-dark.webp')onSky?.(blob);
        return await createImageBitmap(blob,opt);
    }catch(_){return null;}};
    const [day,night]=await Promise.all([one('sky-light.webp'),one('sky-dark.webp')]);
    return {day,night};
}
const screenVS=`#version 300 es
out vec2 uv;void main(){vec2 q=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(q*2.-1.,0.,1.);uv=vec2(q.x,1.-q.y);}`;
function leafMesh(){
    const grid=[],indices=[],lod=[];
    for(let y=0;y<=16;y++)for(let x=0;x<=8;x++)grid.push(y/16,x/4-1);
    for(const [step,side] of [[16,8],[8,4],[4,4],[2,4],[1,1]]){
        const start=indices.length;
        for(let y=0;y<16;y+=step)for(let x=0;x<8;x+=side){
            const a=y*9+x,b=a+side,c=a+9*step,d=c+side;indices.push(a,c,b,b,c,d);
        }
        lod.push({start,count:indices.length-start});
    }
    return {grid:new Float32Array(grid),indices:new Uint16Array(indices),lod};
}
function sizes(canvas){
    let w=Math.max(4,canvas.width),h=Math.max(4,canvas.height);
    const out=[[w,h]];
    for(let i=0;i<4;i++){const divide=i===0&&w*h>950000?3:2;w=Math.max(2,Math.round(w/divide));h=Math.max(2,Math.round(h/divide));out.push([w,h]);}
    return out;
}
function level(index,canvas,data){return index<2?index:(data[6]>.65&&canvas.width>475?3:2);}
// Reuse the leaf geometry while only the panel masks and rear layers move.
function sceneChanges(){
    let lastWind=0,lastTail=0,lastTime=0,lastTheme=-1,lastLod=-1,lastPose=-1,wasActive=false;
    return (data,resized,canvas)=>{
        const [t,w,tail,night]=data,active=Math.abs(w)+Math.abs(tail)>.007,lod=level(2,canvas,data);
        // The cached scene can drive several panel-only frames at high refresh rates.
        if(!resized && night===lastTheme && lod===lastLod && active && wasActive &&
            t-lastTime < (data[6] > .65 ? .012 : .021))return false;
        if(!resized&&night===lastTheme&&lod===lastLod&&Math.abs(data[5]-lastPose)<.00003&&active===wasActive&&
           (!active||(Math.abs(w-lastWind)<.00025&&Math.abs(tail-lastTail)<.00025&&t-lastTime<.006)))return false;
        lastWind=w;lastTail=tail;lastTheme=night;lastTime=t;lastLod=lod;lastPose=data[5];wasActive=active;return true;
    };
}
export async function gpu(canvas,load,art,lost){
    const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});
    if(!adapter)throw Error('WebGPU adapter unavailable');
    const device=await adapter.requestDevice(),format=navigator.gpu.getPreferredCanvasFormat(),mesh=leafMesh();
    const buffers=[],skyTextures=[];let context,closed=false,targets=[],planes=[],dep=null,passes=[],glassGroup,rawGroup,matTex,matView,panelGroup,farNight=-1,lastGlass=-99,key='',pending=0,frameMs=0,lastPlacement=-1;
    function resetTargets(){for(const t of [...targets,...planes])t.destroy();targets=[];planes=[];dep?.destroy();dep=null;matTex?.destroy();matTex=null;farNight=-1;lastGlass=-99;passes=[];glassGroup=null;}
    function dispose(){if(closed)return;closed=true;context?.unconfigure();resetTargets();for(const t of skyTextures)t.destroy();for(const b of buffers)b.destroy();device.destroy();}
    function buffer(data,usage){
        const b=device.createBuffer({size:data.byteLength,usage:usage|GPUBufferUsage.COPY_DST});buffers.push(b);device.queue.writeBuffer(b,0,data);return b;
    }
    try{
        const [wgsl,skyMaps]=await Promise.all([load('garden.wgsl'),loadSkyBitmaps(false,art.onSky)]);
        const module=device.createShaderModule({code:wgsl});
        const depth='depth24plus',rgba='rgba8unorm';
        const attr=Array.from({length:5},(_,i)=>({shaderLocation:i+1,offset:i*16,format:'float32x4'}));
        const vert=[{arrayStride:8,attributes:[{shaderLocation:0,offset:0,format:'float32x2'}]},{arrayStride:80,stepMode:'instance',attributes:attr}];
        const pipeline=(vs,fs,target,layout=[],ds,topology='triangle-list')=>device.createRenderPipelineAsync({layout:'auto',vertex:{module,entryPoint:vs,buffers:layout},
            fragment:{module,entryPoint:fs,constants:fs==='raw'||fs==='animateRear'?{openSky:!!art.openSky}:{},
                targets:[{format:target,...(fs==='panelFS'?{blend:{color:{srcFactor:'src-alpha',dstFactor:'one-minus-src-alpha'},alpha:{srcFactor:'one',dstFactor:'one-minus-src-alpha'}}}:{})}]},primitive:{topology,cullMode:'none'},...(ds?{depthStencil:ds}:{})});
        const sky=await pipeline('vs','sk',rgba,[],{format:depth,depthWriteEnabled:false,depthCompare:'always'});
        const plant=await pipeline('pv','pf',rgba,vert,{format:depth,depthWriteEnabled:true,depthCompare:'less-equal'});
        const underDepth={format:depth,depthWriteEnabled:false,depthCompare:'always'};
        const farUnder=await pipeline('vs','farUnder',rgba,[],underDepth),nearUnder=await pipeline('vs','nearUnder',rgba,[],underDepth);
        const assemble=await pipeline('vs','assemble',rgba),rearFast=art.panes?await pipeline('vs','animateRear',format):null;
        const blur=await pipeline('vs','ds',rgba);
        const quad=[{arrayStride:64,stepMode:'instance',attributes:Array.from({length:4},(_,i)=>({shaderLocation:i,offset:i*16,format:'float32x4'}))}];
        const glass=art.panes?await pipeline('panelVS','panelFS',format,quad,null,'triangle-strip'):await pipeline('vs','fs',format);
        const material=art.panes?await pipeline('vs','fs',rgba):glass;
        const raw=art.panes?await pipeline('vs','raw',format):null;
        context=canvas.getContext('webgpu');if(!context)throw Error('WebGPU canvas unavailable');
        context.configure({device,format,alphaMode:art.openSky?'premultiplied':'opaque'});
        const uniform=buffer(new Float32Array(12),GPUBufferUsage.UNIFORM),vertices=buffer(mesh.grid,GPUBufferUsage.VERTEX),
            instances=buffer(art.plants.data,GPUBufferUsage.VERTEX),indices=buffer(mesh.indices,GPUBufferUsage.INDEX);
        const placement=art.panes?buffer(new Float32Array(16*16),GPUBufferUsage.VERTEX):null;
        const batches=art.plants.batches.map(b=>({...b})),sampler=device.createSampler({magFilter:'linear',minFilter:'linear'});
        const uploadSky=bmp=>{const w=bmp?bmp.width:1,h=bmp?bmp.height:1;
            const t=device.createTexture({size:[w,h],format:rgba,usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST|GPUTextureUsage.RENDER_ATTACHMENT});
            skyTextures.push(t);
            if(bmp){device.queue.copyExternalImageToTexture({source:bmp},{texture:t},[w,h]);bmp.close();}
            else device.queue.writeTexture({texture:t},new Uint8Array([0,0,0,0]),{bytesPerRow:4},[1,1]);
            return t;};
        const skyDayTex=uploadSky(skyMaps.day),skyNightTex=uploadSky(skyMaps.night);
        const group=(pipe,entries)=>device.createBindGroup({layout:pipe.getBindGroupLayout(0),entries:entries.map(([binding,resource])=>({binding,resource}))});
        const globals={buffer:uniform},skyGroup=group(sky,[[0,globals],[1,skyDayTex.createView()],[2,skyNightTex.createView()],[6,sampler]]),plantGroup=group(plant,[[0,globals]]);
        let views=[],planeViews=[],depView,farBaseGroup,nearBaseGroup,sceneGroup,rearGroup;
        function fit(dims){
            const size=sizes(dims);resetTargets();
            targets=size.map(dim=>device.createTexture({size:dim,format:rgba,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING}));
            views=targets.map(t=>t.createView());
            dep=device.createTexture({size:size[0],format:depth,usage:GPUTextureUsage.RENDER_ATTACHMENT});depView=dep.createView();
            planes=[0,1,2].map(()=>device.createTexture({size:size[0],format:rgba,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING}));
            planeViews=planes.map(t=>t.createView());
            farBaseGroup=group(farUnder,[[1,planeViews[0]],[6,sampler]]);
            const back=[[0,globals],[1,planeViews[0]],[2,planeViews[1]],[6,sampler]];
            nearBaseGroup=group(nearUnder,back);const all=[...back,[3,planeViews[2]]];
            sceneGroup=group(assemble,all);if(rearFast)rearGroup=group(rearFast,all);
            passes=views.slice(0,-1).map(v=>group(blur,[[1,v],[6,sampler]]));
            glassGroup=group(material,[[0,globals],...views.map((v,i)=>[i+1,v]),[6,sampler]]);
            if(art.panes){matTex=device.createTexture({size:size[1],format:rgba,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.TEXTURE_BINDING});matView=matTex.createView();panelGroup=group(glass,[[1,matView],[6,sampler]]);}
            if(raw)rawGroup=group(raw,[[0,globals],[1,views[0]],[6,sampler]]);
        }
        const attach=v=>({view:v,loadOp:'clear',storeOp:'store',clearValue:[0,0,0,1]});
        device.lost.then(()=>{if(!closed)lost();});
        const sceneDirty=sceneChanges();
        return {name:'webgpu',dispose,firstFrame:()=>device.queue.onSubmittedWorkDone(),get frameMs(){return frameMs;},draw(data,frame){
            if(closed||pending>=2)return false;
            const dims=frame||canvas,k=dims.width+'/'+dims.height,resized=k!==key;if(resized){fit(dims);key=k;}
            const rebuild=sceneDirty(data,resized,dims);
            if(frame)frame.rawUpdated=rebuild;
            device.queue.writeBuffer(uniform,0,data);
            const cmd=device.createCommandEncoder();
            function triangle(view,pipe,bindings){const p=cmd.beginRenderPass({colorAttachments:[attach(view)]});p.setPipeline(pipe);p.setBindGroup(0,bindings);p.draw(3);p.end();}
            if(rebuild){
                function foliage(view,layer,base,baseGroup){
                    const pass=cmd.beginRenderPass({colorAttachments:[attach(view)],depthStencilAttachment:{view:depView,depthLoadOp:'clear',depthStoreOp:'discard',depthClearValue:1}});
                    pass.setPipeline(base);pass.setBindGroup(0,baseGroup);pass.draw(3);
                    pass.setPipeline(plant);pass.setBindGroup(0,plantGroup);pass.setVertexBuffer(0,vertices);pass.setIndexBuffer(indices,'uint16');
                    for(const b of batches)if(layer<2?b.layer===layer:b.layer>=2){const g=mesh.lod[b.far&&b.lod===2?4:b.far?b.lod:level(b.lod,dims,data)];
                        pass.setVertexBuffer(1,instances,b.start*80,b.count*80);pass.drawIndexed(g.count,b.count,g.start);}
                    pass.end();
                }
                if(farNight!==data[3]){foliage(planeViews[0],0,sky,skyGroup);foliage(planeViews[1],1,farUnder,farBaseGroup);farNight=data[3];}
                foliage(planeViews[2],2,nearUnder,nearBaseGroup);
            }
            const optics=rebuild||!frame||Math.abs(data[0]-lastGlass)>1.25;
            if(optics){
                triangle(views[0],assemble,sceneGroup);lastGlass=data[0];
                for(let i=0;i<passes.length;i++)triangle(views[i+1],blur,passes[i]);
                if(frame)triangle(matView,material,glassGroup);
            }
            const output=context.getCurrentTexture().createView();
            if(frame){
                frame.rawUpdated=rebuild;
                const p=cmd.beginRenderPass({colorAttachments:[attach(output)]});
                p.setPipeline(optics?raw:rearFast);p.setBindGroup(0,optics?rawGroup:rearGroup);p.draw(3);
                if(frame.count){
                    if(lastPlacement!==frame.revision){device.queue.writeBuffer(placement,0,frame.vertices);lastPlacement=frame.revision;}
                    p.setViewport(0,0,canvas.width,canvas.height,0,1);p.setPipeline(glass);
                    p.setBindGroup(0,panelGroup);p.setVertexBuffer(0,placement);p.draw(4,frame.count);
                }
                p.end();
            }else triangle(output,glass,glassGroup);
            const sent=performance.now();device.queue.submit([cmd.finish()]);pending++;
            device.queue.onSubmittedWorkDone().then(()=>{pending--;frameMs=frameMs*.8+(performance.now()-sent)*.2;},()=>{pending--;});
            return true;
        }};
    }catch(e){dispose();throw e;}
}

export async function gl2(canvas,load,art,lost){
    const gl=canvas.getContext('webgl2',{alpha:!!art.openSky,premultipliedAlpha:true,antialias:false,depth:false,stencil:false,powerPreference:'high-performance',preserveDrawingBuffer:false});
    if(!gl)throw Error('WebGL2 unavailable');
    const mesh=leafMesh(),programs=[],shaders=[],buffers=[],vaos=[],skyTextures=[],batches=art.plants.batches.map(b=>({...b}));
    let closed=false,fence=null,targets=[],planes=[],depth=null,matTarget=null,farNight=-1,lastGlass=-99,key='',lastPlacement=-1;
    function onLost(e){e.preventDefault();if(!closed)lost();}
    function reset(){for(const t of [...targets,...planes,matTarget])if(t){gl.deleteFramebuffer(t.fb);gl.deleteTexture(t.tex);}targets=[];planes=[];matTarget=null;farNight=-1;lastGlass=-99;if(depth)gl.deleteRenderbuffer(depth);depth=null;}
    function dispose(){if(closed)return;closed=true;canvas.removeEventListener('webglcontextlost',onLost);reset();if(fence)gl.deleteSync(fence);
        for(const t of skyTextures)gl.deleteTexture(t);for(const v of vaos)gl.deleteVertexArray(v);for(const b of buffers)gl.deleteBuffer(b);for(const p of programs)gl.deleteProgram(p);
        for(const s of shaders)gl.deleteShader(s);gl.getExtension('WEBGL_lose_context')?.loseContext();}
    function shader(type,source){const s=gl.createShader(type);shaders.push(s);gl.shaderSource(s,source);gl.compileShader(s);return s;}
    function buffer(target,data){const b=gl.createBuffer();buffers.push(b);gl.bindBuffer(target,b);gl.bufferData(target,data,gl.STATIC_DRAW);return b;}
    function texture(){const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);return t;}
    try{
        const [src,skyMaps]=await Promise.all([load('garden.glsl'),loadSkyBitmaps(true,art.onSky)]),sections={};
        for(const block of src.replace(/\r/g,'').split(/^\/\/@@ /m).slice(1)){
            const newline=block.indexOf('\n');sections[block.slice(0,newline)]=block.slice(newline+1);
        }
        const common=shader(gl.VERTEX_SHADER,screenVS),parallel=gl.getExtension('KHR_parallel_shader_compile');
        async function program(vs,fs){
            const p=gl.createProgram();programs.push(p);gl.attachShader(p,vs);gl.attachShader(p,shader(gl.FRAGMENT_SHADER,sections[fs]));gl.linkProgram(p);
            if(parallel){const start=performance.now();while(!gl.getProgramParameter(p,parallel.COMPLETION_STATUS_KHR)){
                if(performance.now()-start>8000)throw Error('Shader compilation timed out');await new Promise(r=>setTimeout(r,35));
            }}
            if(!gl.getProgramParameter(p,gl.LINK_STATUS)){
                const logs=gl.getAttachedShaders(p).map(s=>gl.getShaderInfoLog(s)).filter(Boolean);
                throw Error(fs+': '+(logs.join('; ')||gl.getProgramInfoLog(p)||'WebGL link failed'));
            }
            return {p,m:gl.getUniformLocation(p,'motion'),v:gl.getUniformLocation(p,'view'),b:gl.getUniformLocation(p,'breeze')};
        }
        const sky=await program(common,'sky'),plant=await program(shader(gl.VERTEX_SHADER,sections['plant-vs']),'plant-fs'),
            blur=await program(common,'blur'),glass=art.panes?await program(shader(gl.VERTEX_SHADER,sections['panel-vs']),'panel-fs'):await program(common,'glass'),
            raw=art.panes?await program(common,'raw'):null,material=art.panes?await program(common,'glass'):glass;
        const farUnder=await program(common,'far-under'),nearUnder=await program(common,'near-under'),assemble=await program(common,'assemble'),
            rearFast=art.panes?await program(common,'animate-rear'):null;
        for(const prog of [farUnder,nearUnder,assemble,rearFast])if(prog){gl.useProgram(prog.p);['scene','levelA','levelB'].forEach((n,i)=>gl.uniform1i(gl.getUniformLocation(prog.p,n),i));}
        for(const prog of [raw,rearFast])if(prog){gl.useProgram(prog.p);gl.uniform1i(gl.getUniformLocation(prog.p,'openSky'),art.openSky?1:0);}
        gl.useProgram(sky.p);gl.uniform1i(gl.getUniformLocation(sky.p,'scene'),0);gl.uniform1i(gl.getUniformLocation(sky.p,'levelA'),1);
        const uploadSky=bmp=>{const t=texture();skyTextures.push(t);
            if(bmp){gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,bmp);bmp.close();}
            else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0,0]));
            return t;};
        const skyDayTex=uploadSky(skyMaps.day),skyNightTex=uploadSky(skyMaps.night);
        const grid=buffer(gl.ARRAY_BUFFER,mesh.grid),inst=buffer(gl.ARRAY_BUFFER,art.plants.data),idx=buffer(gl.ELEMENT_ARRAY_BUFFER,mesh.indices);
        for(const b of batches){
            const vao=gl.createVertexArray();vaos.push(vao);gl.bindVertexArray(vao);
            gl.bindBuffer(gl.ARRAY_BUFFER,grid);gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,8,0);
            gl.bindBuffer(gl.ARRAY_BUFFER,inst);
            for(let i=0;i<5;i++){gl.enableVertexAttribArray(i+1);gl.vertexAttribPointer(i+1,4,gl.FLOAT,false,80,b.start*80+i*16);gl.vertexAttribDivisor(i+1,1);}
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,idx);
        }
        let panelVAO=null,placement=null;
        if(art.panes){
            panelVAO=gl.createVertexArray();vaos.push(panelVAO);gl.bindVertexArray(panelVAO);
            placement=gl.createBuffer();buffers.push(placement);gl.bindBuffer(gl.ARRAY_BUFFER,placement);gl.bufferData(gl.ARRAY_BUFFER,16*64,gl.DYNAMIC_DRAW);
            for(let i=0;i<4;i++){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,4,gl.FLOAT,false,64,i*16);gl.vertexAttribDivisor(i,1);}
            gl.useProgram(raw.p);gl.uniform1i(gl.getUniformLocation(raw.p,'scene'),0);
        }
        gl.bindVertexArray(null);
        gl.useProgram(material.p);['scene','levelA','levelB','levelC','levelD'].forEach((name,i)=>gl.uniform1i(gl.getUniformLocation(material.p,name),i));
        if(art.panes){gl.useProgram(glass.p);gl.uniform1i(gl.getUniformLocation(glass.p,'scene'),0);}
        gl.useProgram(blur.p);gl.uniform1i(gl.getUniformLocation(blur.p,'scene'),0);
        function fit(dims){
            reset();gl.activeTexture(gl.TEXTURE0);
            const size=sizes(dims);
            for(const [w,h] of [...size,size[0],size[0],size[0]]){
                const tex=texture();gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
                const fb=gl.createFramebuffer();targets.push({w,h,tex,fb});gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
                gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);
                if(targets.length===1){depth=gl.createRenderbuffer();gl.bindRenderbuffer(gl.RENDERBUFFER,depth);
                    gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,w,h);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);}
                if(targets.length>size.length)gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);
                if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Garden framebuffer unavailable');
            }
            planes=targets.splice(size.length);
            if(art.panes){const [w,h]=size[1],tex=texture();gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
                const fb=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);matTarget={tex,fb,w,h};}
            gl.bindFramebuffer(gl.FRAMEBUFFER,null);
        }
        function target(t){gl.bindFramebuffer(gl.FRAMEBUFFER,t?t.fb:null);gl.viewport(0,0,t?t.w:canvas.width,t?t.h:canvas.height);}
        function use(p,data){gl.useProgram(p.p);if(p.m)gl.uniform4fv(p.m,data,0,4);if(p.v)gl.uniform4fv(p.v,data,4,4);if(p.b&&data.length>=12)gl.uniform4fv(p.b,data,8,4);}
        function bind(t,i){gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,t);}
        canvas.addEventListener('webglcontextlost',onLost);
        const sceneDirty=sceneChanges();
        function firstFrame(){const start=performance.now();return new Promise(resolve=>{function check(){
            if(closed||!fence||gl.clientWaitSync(fence,0,0)!==gl.TIMEOUT_EXPIRED||performance.now()-start>1800)resolve();
            else setTimeout(check,8);
        }check();});}
        return {name:'webgl2',dispose,firstFrame,draw(data,frame){
            if(closed||gl.isContextLost())return false;
            if(fence){const s=gl.clientWaitSync(fence,0,0);if(s===gl.TIMEOUT_EXPIRED)return false;
                gl.deleteSync(fence);fence=null;if(s===gl.WAIT_FAILED)return false;}
            const dims=frame||canvas,k=dims.width+'/'+dims.height,resized=k!==key;if(resized){fit(dims);key=k;}
            const rebuild=sceneDirty(data,resized,dims);
            if(frame)frame.rawUpdated=rebuild;
            if(rebuild){
                function foliage(targetTex,layer,base){
                    target(targetTex);gl.bindVertexArray(null);gl.depthMask(true);gl.clearDepth(1);gl.clear(gl.DEPTH_BUFFER_BIT);
                    gl.disable(gl.DEPTH_TEST);use(base,data);
                    if(layer===0){bind(skyDayTex,0);bind(skyNightTex,1);}else{if(layer>=1)bind(planes[0].tex,0);if(layer>=2)bind(planes[1].tex,1);}
                    gl.drawArrays(gl.TRIANGLES,0,3);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);use(plant,data);
                    for(const [i,b] of batches.entries())if(layer<2?b.layer===layer:b.layer>=2){
                        const g=mesh.lod[b.far&&b.lod===2?4:b.far?b.lod:level(b.lod,dims,data)];gl.bindVertexArray(vaos[i]);gl.drawElementsInstanced(gl.TRIANGLES,g.count,gl.UNSIGNED_SHORT,g.start*2,b.count);}
                }
                if(farNight!==data[3]){foliage(planes[0],0,sky);foliage(planes[1],1,farUnder);farNight=data[3];}
                foliage(planes[2],2,nearUnder);
            }
            gl.bindVertexArray(null);gl.disable(gl.DEPTH_TEST);
            const optics=rebuild||!frame||Math.abs(data[0]-lastGlass)>1.25;
            if(optics){
                target(targets[0]);use(assemble,data);planes.forEach((t,i)=>bind(t.tex,i));gl.drawArrays(gl.TRIANGLES,0,3);lastGlass=data[0];
                gl.useProgram(blur.p);
                for(let i=0;i<targets.length-1;i++){target(targets[i+1]);bind(targets[i].tex,0);gl.drawArrays(gl.TRIANGLES,0,3);}
                if(frame){target(matTarget);use(material,data);targets.forEach((t,i)=>bind(t.tex,i));gl.drawArrays(gl.TRIANGLES,0,3);}
            }
            target(null);gl.bindVertexArray(null);
            if(frame){if(optics){use(raw,data);bind(targets[0].tex,0);}else{use(rearFast,data);planes.forEach((t,i)=>bind(t.tex,i));}gl.drawArrays(gl.TRIANGLES,0,3);}
            use(glass,data);if(frame)bind(matTarget.tex,0);else targets.forEach((t,i)=>bind(t.tex,i));
            if(frame){
                frame.rawUpdated=rebuild;
                if(frame.count){
                    gl.bindVertexArray(panelVAO);
                    if(lastPlacement!==frame.revision){gl.bindBuffer(gl.ARRAY_BUFFER,placement);gl.bufferSubData(gl.ARRAY_BUFFER,0,frame.vertices);lastPlacement=frame.revision;}
                    gl.enable(gl.BLEND);gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,frame.count);gl.disable(gl.BLEND);gl.bindVertexArray(null);
                }
            }else gl.drawArrays(gl.TRIANGLES,0,3);
            fence=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);gl.flush();return true;
        }};
    }catch(e){dispose();throw e;}
}
