#import <Foundation/Foundation.h>
#import <Vision/Vision.h>
#import <CoreGraphics/CoreGraphics.h>
#import <CoreVideo/CoreVideo.h>
#include <stdint.h>
#include <string.h>

int32_t img_subject_mask(const uint8_t *rgba, size_t rgba_len, uint32_t w, uint32_t h, uint8_t *alpha, size_t alpha_len) {
    if (rgba_len < (size_t)w * h * 4 || alpha_len < (size_t)w * h) return -1;
    @autoreleasepool {
        CGColorSpaceRef cs = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
        CGDataProviderRef dp = CGDataProviderCreateWithData(NULL, rgba, rgba_len, NULL);
        CGImageRef img = CGImageCreate(w, h, 8, 32, (size_t)w * 4, cs,
            kCGBitmapByteOrderDefault | kCGImageAlphaLast, dp, NULL, false, kCGRenderingIntentDefault);
        CGDataProviderRelease(dp);
        CGColorSpaceRelease(cs);
        if (!img) return -2;
        VNImageRequestHandler *handler = [[VNImageRequestHandler alloc] initWithCGImage:img options:@{}];
        VNGenerateForegroundInstanceMaskRequest *req = [VNGenerateForegroundInstanceMaskRequest new];
        NSError *err = nil;
        BOOL ok = [handler performRequests:@[req] error:&err];
        if (!ok) { CGImageRelease(img); return -3; }
        VNInstanceMaskObservation *obs = req.results.firstObject;
        if (!obs || obs.allInstances.count == 0) { CGImageRelease(img); return 1; }
        CVPixelBufferRef mask = [obs generateScaledMaskForImageForInstances:obs.allInstances fromRequestHandler:handler error:&err];
        CGImageRelease(img);
        if (!mask) return -4;
        CVPixelBufferLockBaseAddress(mask, kCVPixelBufferLock_ReadOnly);
        size_t mw = CVPixelBufferGetWidth(mask), mh = CVPixelBufferGetHeight(mask);
        size_t stride = CVPixelBufferGetBytesPerRow(mask);
        OSType fmt = CVPixelBufferGetPixelFormatType(mask);
        const uint8_t *base = CVPixelBufferGetBaseAddress(mask);
        int32_t rc = 0;
        if (mw != w || mh != h) rc = -5;
        else if (fmt == kCVPixelFormatType_OneComponent32Float) {
            for (size_t y = 0; y < h; y++) {
                const float *row = (const float *)(base + y * stride);
                for (size_t x = 0; x < w; x++) {
                    float v = row[x]; v = v < 0 ? 0 : (v > 1 ? 1 : v);
                    alpha[y * w + x] = (uint8_t)(v * 255.0f + 0.5f);
                }
            }
        } else if (fmt == kCVPixelFormatType_OneComponent8) {
            for (size_t y = 0; y < h; y++) memcpy(alpha + y * w, base + y * stride, w);
        } else rc = -6;
        CVPixelBufferUnlockBaseAddress(mask, kCVPixelBufferLock_ReadOnly);
        CVPixelBufferRelease(mask);
        return rc;
    }
}
