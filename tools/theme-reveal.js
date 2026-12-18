/* Lossless APNG. Compose two settled, synthetic themes; never sample an
 * in-progress transition. Each pass paints only the newly exposed annulus. */
async ({ day, night, x, y }) => {
    const decode = async url => {
        const img = new Image();
        img.src = url;
        await img.decode();
        return img;
    };
    const [light, dark] = await Promise.all([decode(day), decode(night)]);
    const {width, height} = light;
    if (dark.width !== width || dark.height !== height) throw Error('Theme sizes differ');
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', {willReadFrequently:true});
    function pixels(img) {
        ctx.drawImage(img, 0, 0);
        return new Uint32Array(ctx.getImageData(0, 0, width, height).data.buffer);
    }
    const start = pixels(light), end = pixels(dark);
    const outer = Math.hypot(Math.max(x, width-x), Math.max(y, height-y));
    const steps = 46;
    const rings = Array.from({length:steps}, () => []);
    const radius = Array.from({length:steps}, (_,i) => {
        const t = (i+1) / steps;
        // Accelerate from the button, coast across the cards, settle at the edge.
        return outer * (0.18*t + 0.82*t*t*(3-2*t));
    });
    for (let i=0; i<start.length; i++) {
        if (start[i] === end[i]) continue;
        const distance = Math.hypot(i%width + .5 - x, Math.floor(i/width) + .5 - y);
        let lo=0, hi=steps-1;
        while (lo < hi) {
            const mid = (lo+hi) >> 1;
            if (radius[mid] < distance) lo=mid+1;
            else hi=mid;
        }
        rings[lo].push(i);
    }

    const u32 = n => new Uint8Array([n>>>24, n>>>16, n>>>8, n]);
    const crc = Uint32Array.from({length:256}, (_,n) => {
        for (let k=0;k<8;k++) n = (n&1 ? 0xedb88320 : 0) ^ (n>>>1);
        return n;
    });
    const parts = [new Uint8Array([137,80,78,71,13,10,26,10])];
    function chunk(type,...blocks) {
        let size=0, hash=0xffffffff;
        for (const block of blocks) size+=block.length;
        const tag = new TextEncoder().encode(type);
        for (const block of [tag,...blocks]) {
            for (const n of block) hash=crc[(hash^n)&255] ^ (hash>>>8);
        }
        parts.push(u32(size),tag,...blocks,u32(hash^0xffffffff));
    }
    const bands = rings.filter(r=>r.length);
    chunk('IHDR',u32(width),u32(height),new Uint8Array([8,6,0,0,0]));
    chunk('acTL',u32(1+2*bands.length),u32(0));
    let seq=0;
    async function frame(source, indices, ms) {
        let left=0, top=0, right=width-1, bottom=height-1;
        if (indices) {
            left=width;top=height;right=bottom=0;
            for (const i of indices) {
                const col=i%width, row=(i/width)|0;
                left=Math.min(left,col);right=Math.max(right,col);
                top=Math.min(top,row);bottom=Math.max(bottom,row);
            }
        }
        const w=right-left+1, h=bottom-top+1;
        const rgba=new Uint32Array(w*h);
        if (!indices) rgba.set(source);
        else for(const i of indices) rgba[(((i/width)|0)-top)*w + i%width-left]=source[i];
        const data = new Uint8Array(rgba.buffer);
        const stride=w*4+1, scan=new Uint8Array(stride*h);
        // PNG Sub filter: horizontal deltas compress long runs of glass and type.
        for (let row=0;row<h;row++) {
            scan[row*stride]=1;
            for(let col=0,k=row*w*4;col<w*4;col++,k++)
                scan[row*stride+1+col]=data[k]-(col<4?0:data[k-4]);
        }
        const stream=new Blob([scan]).stream().pipeThrough(new CompressionStream('deflate'));
        const z=new Uint8Array(await new Response(stream).arrayBuffer());
        // APNG dispose NONE and blend OVER preserve all pixels outside the new band.
        chunk('fcTL',u32(seq++),u32(w),u32(h),u32(left),u32(top),
            new Uint8Array([ms>>>8,ms,3,232,0,indices?1:0]));
        if(indices) chunk('fdAT',u32(seq++),z);
        else chunk('IDAT',z);
    }
    await frame(start,null,2250);
    for(const target of [end,start]) {
        for(const band of bands)
            await frame(target,band,band===bands.at(-1)?(target===end?2700:22):22);
    }
    chunk('IEND');
    const reader = new FileReader();
    const encoded = new Promise((resolve,reject) => {
        reader.onload=()=>resolve(reader.result.split(',')[1]);
        reader.onerror=reject;
    });
    reader.readAsDataURL(new Blob(parts,{type:'image/png'}));
    return encoded;
}
