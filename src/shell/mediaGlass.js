import Cairo from 'cairo';
import GdkPixbuf from 'gi://GdkPixbuf';

const SIZE = 36;

// Sample the centre of the cover once. Cairo enlarges this small, soft image
// inside the glass, without a temporary file or an extra actor allocation.
export function artworkSurface(pixbuf) {
    const side = Math.min(pixbuf.width, pixbuf.height);
    const crop = pixbuf.new_subpixbuf(Math.floor((pixbuf.width - side) / 2),
        Math.floor((pixbuf.height - side) / 2), side, side);
    const tiny = crop.scale_simple(SIZE, SIZE, GdkPixbuf.InterpType.BILINEAR);
    const pixels = tiny.read_pixel_bytes().get_data();
    const surface = new Cairo.ImageSurface(Cairo.Format.ARGB32, SIZE, SIZE);
    const cr = new Cairo.Context(surface);
    for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
            const i = y * tiny.rowstride + x * tiny.n_channels;
            cr.setSourceRGBA(pixels[i] / 255, pixels[i + 1] / 255, pixels[i + 2] / 255,
                tiny.has_alpha ? pixels[i + 3] / 255 : 1);
            cr.rectangle(x, y, 1, 1);
            cr.fill();
        }
    }
    cr.$dispose();
    return surface;
}

// Blend in premultiplied alpha at thumbnail resolution. An interrupted fade
// can use this exact image as its next starting point, including fades to clear.
export function blendArtwork(from, to, t) {
    if (from === to || t >= 1)
        return to;
    if (t <= 0)
        return from;
    const surface = new Cairo.ImageSurface(Cairo.Format.ARGB32, SIZE, SIZE);
    const cr = new Cairo.Context(surface);
    cr.setOperator(Cairo.Operator.ADD);
    for (const [image, alpha] of [[from, 1 - t], [to, t]]) {
        if (image) {
            cr.setSourceSurface(image, 0, 0);
            cr.paintWithAlpha(alpha);
        }
    }
    cr.$dispose();
    return surface;
}
