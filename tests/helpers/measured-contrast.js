function measuredContrast(element) {
    const context = document.createElement("canvas").getContext("2d");
    const luminance = color => {
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        const channels = [...context.getImageData(0, 0, 1, 1).data].slice(0, 3).map(value => {
            const srgb = value / 255;
            return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
        });
        return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
    };
    const text = element.querySelector("p") || element;
    const foreground = getComputedStyle(text).color;
    let surface = element;
    while (surface.parentElement && getComputedStyle(surface).backgroundColor === "rgba(0, 0, 0, 0)") {
        surface = surface.parentElement;
    }
    const background = getComputedStyle(surface).backgroundColor;
    const a = luminance(foreground), b = luminance(background);
    return { foreground, background, fontPx: parseFloat(getComputedStyle(text).fontSize), ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
}

module.exports = { measuredContrast };
