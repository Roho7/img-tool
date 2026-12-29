#import <Foundation/Foundation.h>
#import <Vision/Vision.h>
#import <CoreGraphics/CoreGraphics.h>
#import <CoreVideo/CoreVideo.h>
#import <ImageIO/ImageIO.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#include <stdint.h>
#include <string.h>

static CGImageRef wrap_rgba(const uint8_t *rgba, size_t len, uint32_t w, uint32_t h, CGImageAlphaInfo alpha) {
    CGColorSpaceRef space = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    CGDataProviderRef provider = CGDataProviderCreateWithData(NULL, rgba, len, NULL);
    CGImageRef image = CGImageCreate(w, h, 8, 32, (size_t)w * 4, space,
        kCGBitmapByteOrderDefault | alpha, provider, NULL, false, kCGRenderingIntentDefault);
    CGDataProviderRelease(provider);
    CGColorSpaceRelease(space);
    return image;
}

static uint8_t mask_at(const uint8_t *base, size_t stride, OSType format, size_t x, size_t y) {
    if (format == kCVPixelFormatType_OneComponent8) return base[y * stride + x];
    float v = ((const float *)(base + y * stride))[x];
    v = v < 0 ? 0 : (v > 1 ? 1 : v);
    return (uint8_t)(v * 255.0f + 0.5f);
}

// 0: alpha scaled by the subject mask. 1: Vision found no subject. <0: Vision failed.
int32_t img_remove_background(uint8_t *rgba, size_t len, uint32_t w, uint32_t h) {
    if (len < (size_t)w * h * 4) return -1;
    @autoreleasepool {
        CGImageRef image = wrap_rgba(rgba, len, w, h, kCGImageAlphaLast);
        if (!image) return -2;
        VNImageRequestHandler *handler = [[VNImageRequestHandler alloc] initWithCGImage:image options:@{}];
        VNGenerateForegroundInstanceMaskRequest *request = [VNGenerateForegroundInstanceMaskRequest new];
        NSError *error = nil;
        BOOL ran = [handler performRequests:@[request] error:&error];
        VNInstanceMaskObservation *found = ran ? request.results.firstObject : nil;
        CVPixelBufferRef mask = NULL;
        if (found && found.allInstances.count > 0) {
            mask = [found generateScaledMaskForImageForInstances:found.allInstances fromRequestHandler:handler error:&error];
        }
        CGImageRelease(image);
        if (!ran) return -3;
        if (!found || found.allInstances.count == 0) return 1;
        if (!mask) return -4;

        CVPixelBufferLockBaseAddress(mask, kCVPixelBufferLock_ReadOnly);
        size_t stride = CVPixelBufferGetBytesPerRow(mask);
        OSType format = CVPixelBufferGetPixelFormatType(mask);
        const uint8_t *base = CVPixelBufferGetBaseAddress(mask);
        int32_t status = 0;
        if (CVPixelBufferGetWidth(mask) != w || CVPixelBufferGetHeight(mask) != h) status = -5;
        else if (format != kCVPixelFormatType_OneComponent32Float && format != kCVPixelFormatType_OneComponent8) status = -6;
        else {
            for (size_t y = 0; y < h; y++) {
                uint8_t *row = rgba + y * (size_t)w * 4;
                for (size_t x = 0; x < w; x++) {
                    uint32_t kept = (uint32_t)row[x * 4 + 3] * mask_at(base, stride, format, x, y);
                    row[x * 4 + 3] = (uint8_t)((kept + 127) / 255);
                }
            }
        }
        CVPixelBufferUnlockBaseAddress(mask, kCVPixelBufferLock_ReadOnly);
        CVPixelBufferRelease(mask);
        return status;
    }
}

static CGImageSourceRef open_source(const uint8_t *bytes, size_t len) {
    CFDataRef data = CFDataCreateWithBytesNoCopy(NULL, bytes, (CFIndex)len, kCFAllocatorNull);
    CGImageSourceRef source = CGImageSourceCreateWithData(data, NULL);
    CFRelease(data);
    if (source && CGImageSourceGetCount(source) == 0) {
        CFRelease(source);
        return NULL;
    }
    return source;
}

// Reports the first image as ImageIO would decode it: dimensions after EXIF orientation,
// and the file extension of its type, NUL-padded into `ext`. 0 on success.
int32_t img_probe(const uint8_t *bytes, size_t len, uint32_t *w, uint32_t *h, uint32_t *has_alpha,
                  uint32_t *orientation, uint8_t *ext, size_t ext_len) {
    @autoreleasepool {
        CGImageSourceRef source = open_source(bytes, len);
        if (!source) return 1;
        NSDictionary *props = CFBridgingRelease(CGImageSourceCopyPropertiesAtIndex(source, 0, NULL));
        NSString *type = (__bridge NSString *)CGImageSourceGetType(source);
        NSString *name = type ? [UTType typeWithIdentifier:type].preferredFilenameExtension : nil;
        CFRelease(source);
        NSNumber *pw = props[(id)kCGImagePropertyPixelWidth], *ph = props[(id)kCGImagePropertyPixelHeight];
        if (!pw || !ph || !name) return 2;
        uint32_t turn = [props[(id)kCGImagePropertyOrientation] unsignedIntValue];
        if (turn < 1 || turn > 8) turn = 1;
        bool sideways = turn >= 5;
        *w = sideways ? ph.unsignedIntValue : pw.unsignedIntValue;
        *h = sideways ? pw.unsignedIntValue : ph.unsignedIntValue;
        *has_alpha = [props[(id)kCGImagePropertyHasAlpha] boolValue] ? 1 : 0;
        *orientation = turn;
        memset(ext, 0, ext_len);
        const char *text = name.UTF8String;
        size_t n = strlen(text);
        if (n > ext_len) return 3;
        memcpy(ext, text, n);
        return 0;
    }
}

// Decodes the first image to straight RGBA8 at the `w` x `h` that img_probe reported.
int32_t img_decode(const uint8_t *bytes, size_t len, uint8_t *rgba, size_t rgba_len, uint32_t w, uint32_t h) {
    if (rgba_len < (size_t)w * h * 4) return -1;
    @autoreleasepool {
        CGImageSourceRef source = open_source(bytes, len);
        if (!source) return 1;
        // The thumbnail API is the one ImageIO call that applies EXIF orientation for us.
        NSDictionary *options = @{
            (id)kCGImageSourceCreateThumbnailFromImageAlways: @YES,
            (id)kCGImageSourceCreateThumbnailWithTransform: @YES,
            (id)kCGImageSourceThumbnailMaxPixelSize: @(MAX(w, h)),
        };
        CGImageRef image = CGImageSourceCreateThumbnailAtIndex(source, 0, (__bridge CFDictionaryRef)options);
        CFRelease(source);
        if (!image) return 2;
        if (CGImageGetWidth(image) != w || CGImageGetHeight(image) != h) {
            CGImageRelease(image);
            return 3;
        }
        CGColorSpaceRef space = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
        CGContextRef canvas = CGBitmapContextCreate(rgba, w, h, 8, (size_t)w * 4, space,
            kCGBitmapByteOrderDefault | kCGImageAlphaPremultipliedLast);
        CGColorSpaceRelease(space);
        if (!canvas) {
            CGImageRelease(image);
            return 4;
        }
        CGContextSetBlendMode(canvas, kCGBlendModeCopy);
        CGContextDrawImage(canvas, CGRectMake(0, 0, w, h), image);
        CGContextRelease(canvas);
        CGImageRelease(image);
        size_t pixels = (size_t)w * h;
        for (size_t i = 0; i < pixels; i++) {
            uint8_t *p = rgba + i * 4;
            uint32_t a = p[3];
            if (a == 0 || a == 255) continue;
            for (int c = 0; c < 3; c++) {
                uint32_t v = ((uint32_t)p[c] * 255 + a / 2) / a;
                p[c] = v > 255 ? 255 : (uint8_t)v;
            }
        }
        return 0;
    }
}

// Encodes straight RGBA8 as the ImageIO type `uti`. Returns the byte count written to `out`,
// -1 for bad arguments, -2 when ImageIO refuses, -3 when `out` is too small.
int64_t img_encode(const uint8_t *rgba, size_t len, uint32_t w, uint32_t h, const uint8_t *uti, size_t uti_len,
                   uint32_t quality, uint8_t *out, size_t out_len) {
    if (len < (size_t)w * h * 4) return -1;
    @autoreleasepool {
        bool opaque = true;
        for (size_t i = 3; i < (size_t)w * h * 4; i += 4) {
            if (rgba[i] != 255) { opaque = false; break; }
        }
        NSString *type = [[NSString alloc] initWithBytes:uti length:uti_len encoding:NSUTF8StringEncoding];
        CGImageRef image = wrap_rgba(rgba, len, w, h, opaque ? kCGImageAlphaNoneSkipLast : kCGImageAlphaLast);
        if (!type || !image) {
            CGImageRelease(image);
            return -1;
        }
        NSMutableData *data = [NSMutableData data];
        CGImageDestinationRef sink = CGImageDestinationCreateWithData((__bridge CFMutableDataRef)data, (__bridge CFStringRef)type, 1, NULL);
        bool written = false;
        if (sink) {
            NSDictionary *options = @{(id)kCGImageDestinationLossyCompressionQuality: @(quality / 100.0)};
            CGImageDestinationAddImage(sink, image, (__bridge CFDictionaryRef)options);
            written = CGImageDestinationFinalize(sink);
            CFRelease(sink);
        }
        CGImageRelease(image);
        if (!written) return -2;
        if (data.length > out_len) return -3;
        memcpy(out, data.bytes, data.length);
        return (int64_t)data.length;
    }
}
