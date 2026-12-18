// Offline texture generation. All coordinates are in the garden's 25:16 art space.
// Rendering clients sample a single texture alongside the cached far foliage.
() => {
    let seed = 73919;
    function random() {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        return (seed >>> 0) / 4294967296;
    }

    const width = 3200, height = 2048;
    const sky = document.createElement('canvas');
    sky.width = width;
    sky.height = height;
    const ctx = sky.getContext('2d', { alpha: false });
    const cloud = document.createElement('canvas');
    cloud.width = 1600;
    cloud.height = 1024;
    const fog = cloud.getContext('2d', { alpha: false });
    const pixels = fog.createImageData(cloud.width, cloud.height);
    const samples = Float32Array.from({ length: 256 * 256 }, random);
    const at = (x, y) => samples[(x & 255) + ((y & 255) << 8)];
    const mix = (a, b, amount) => a + (b - a) * amount;
    const smooth = x => x * x * (3 - 2 * x);
    const bell = x => Math.exp(-x * x);
    function noise(x, y) {
        const i = Math.floor(x), j = Math.floor(y);
        const a = smooth(x - i), b = smooth(y - j);
        return mix(mix(at(i, j), at(i + 1, j), a),
                   mix(at(i, j + 1), at(i + 1, j + 1), a), b);
    }
    function dust(x, y) {
        let sum = 0, weight = .48;
        for (let k = 0; k < 7; k++) {
            sum += (noise(x, y) - .5) * weight;
            const tx = x * 1.84 + y * .95 + 30.1;
            y = -x * .95 + y * 1.84 + 13;
            x = tx;
            weight *= .61;
        }
        return sum;
    }
    const stream = x => .44 - .48 * x + .052 * Math.cos(x * 5.1 + 1.1);
    for (let y = 0, i = 0; y < cloud.height; y++) {
        const v = y / cloud.height;
        for (let x = 0; x < cloud.width; x++, i += 4) {
            const u = x / cloud.width;
            const haze = dust(5 * u, 4 * v);
            const powder = dust(17 * u, 13 * v);
            const delta = v - stream(u) + .17 * haze;
            const band = bell(delta * 5.7) * (.86 + .86 * haze + .44 * powder);
            const lane = bell((delta - powder * .08) * 19) * (.38 + .4 * powder);
            const pearl = Math.max(0, band - lane) * (.73 + 1.38 * powder);
            const amber = bell((u - .7) * 4.5) * bell((v - .23) * 4.3);
            const glow = bell((u - .13) * 4.1) * bell((v - .61) * 3.8);
            const grain = (random() - .5) * 2.3;
            pixels.data[i] = 26 + 31 * band + 68 * pearl + 48 * amber + 8 * glow + 6 * haze + grain;
            pixels.data[i+1] = 22 + 22 * band + 52 * pearl + 24 * amber + 31 * glow + 8 * haze + grain;
            pixels.data[i+2] = 37 + 52 * band + 67 * pearl + 17 * amber + 30 * glow + 13 * haze + grain;
            pixels.data[i+3] = 255;
        }
    }
    fog.putImageData(pixels, 0, 0);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(cloud, 0, 0, width, height);
    ctx.globalCompositeOperation = 'lighter';
    const tints = ['255,236,220', '206,222,255', '254,223,178', '253,248,255'];
    function star(x, y, radius, luminance, color, flare) {
        const reach = radius * (flare ? 8.6 : 2.5);
        const light = ctx.createRadialGradient(x, y, 0, x, y, reach);
        const tint = amount => 'rgba(' + color + ',' + (amount * luminance) + ')';
        light.addColorStop(0, tint(1));
        light.addColorStop(flare ? .12 : .30, tint(.45));
        light.addColorStop(flare ? .27 : .62, tint(.095));
        light.addColorStop(1, tint(0));
        ctx.fillStyle = light;
        ctx.fillRect(x - reach, y - reach, reach * 2, reach * 2);
        if (flare) {
            ctx.fillStyle = tint(.88);
            ctx.beginPath();
            const length = radius * 4.9;
            for (let k = 0; k < 8; k++) {
                const angle = k * Math.PI / 4;
                const r = k % 2 ? radius * .31 : length;
                ctx.lineTo(x + Math.cos(angle) * r, y + Math.sin(angle) * r);
            }
            ctx.fill();
        }
    }
    for (let i = 0; i < 9700; i++) {
        const u = random();
        const v = i < 4400 ? random() : stream(u) + (random()+random()+random()-1.5)*.24;
        if (v < 0 || v > 1) continue;
        const size = random() ** 6;
        star(u*width, v*height, .48 + size * 1.55, (.24 + size * .64) * (1 - .52 * v),
            tints[Math.floor(random() * tints.length)], false);
    }
    for (const [u,v,r] of [[.032,.186,2.2],[.147,.058,3.2],[.287,.305,2.7],[.336,.116,2.3],
        [.391,.364,3.1],[.466,.019,2.7],[.567,.146,3.6],[.697,.184,2.2],[.76,.051,2.7],
        [.826,.287,2.8],[.967,.068,3.4],[.094,.438,2.5],[.483,.481,2.1],[.638,.367,2.4]]) {
        star(u*width, v*height, r, .94, tints[r > 3 ? 2 : 3], true);
    }
    return sky.toDataURL('image/webp', .928).split(',')[1];
}
