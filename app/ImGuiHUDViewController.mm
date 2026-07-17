// ImGuiHUDViewController.mm — Metal + Dear ImGui host, touch-driven.
//
// Requires (add to your Theos SUBPROJECT / Makefile SRC):
//   imgui/*.cpp
//   imgui/backends/imgui_impl_metal.mm
//   menu/Menu.cpp
// Frameworks: Metal QuartzCore UIKit
//
// This VC owns a CAMetalLayer + CADisplayLink and pumps one ImGui frame per
// vsync, feeding UITouch input into ImGui's IO as a single "mouse".
#import "ImGuiHUDViewController.h"
#import <Metal/Metal.h>
#import <QuartzCore/QuartzCore.h>

#include "imgui.h"
#include "imgui_impl_metal.h"
#include "../menu/Menu.h"
#include "../menu/Theme.h"

@interface ImGuiHUDViewController ()
@property (nonatomic, strong) id<MTLDevice>       device;
@property (nonatomic, strong) id<MTLCommandQueue> queue;
@property (nonatomic, strong) CAMetalLayer       *metalLayer;
@property (nonatomic, strong) CADisplayLink      *displayLink;
@property (nonatomic, assign) bool                touching;
@end

@implementation ImGuiHUDViewController

- (void)loadView {
    // Transparent, full-screen view; touches outside ImGui widgets fall through
    // (see hitTest note in INTEGRATION.md if you want click-through).
    UIView *v = [[UIView alloc] initWithFrame:UIScreen.mainScreen.bounds];
    v.backgroundColor = UIColor.clearColor;
    v.multipleTouchEnabled = YES;
    self.view = v;
}

- (void)viewDidLoad {
    [super viewDidLoad];

    self.device = MTLCreateSystemDefaultDevice();
    self.queue  = [self.device newCommandQueue];

    CAMetalLayer *layer = [CAMetalLayer layer];
    layer.device          = self.device;
    layer.pixelFormat     = MTLPixelFormatBGRA8Unorm;
    layer.framebufferOnly = YES;
    layer.opaque          = NO;                 // let the HUD stay transparent
    layer.frame           = self.view.bounds;
    [self.view.layer addSublayer:layer];
    self.metalLayer = layer;

    IMGUI_CHECKVERSION();
    ImGui::CreateContext();
    ImGuiIO &io = ImGui::GetIO();
    io.IniFilename = nullptr;                   // don't write imgui.ini
    io.ConfigFlags |= ImGuiConfigFlags_NoMouseCursorChange;
    Theme::Apply();
    ImGui_ImplMetal_Init(self.device);

    self.displayLink = [CADisplayLink displayLinkWithTarget:self selector:@selector(render)];
    [self.displayLink addToRunLoop:NSRunLoop.mainRunLoop forMode:NSRunLoopCommonModes];
}

- (void)viewDidLayoutSubviews {
    [super viewDidLayoutSubviews];
    CGFloat scale = UIScreen.mainScreen.scale;
    self.metalLayer.frame = self.view.bounds;
    self.metalLayer.contentsScale = scale;
    self.metalLayer.drawableSize = CGSizeMake(self.view.bounds.size.width  * scale,
                                              self.view.bounds.size.height * scale);
}

- (void)render {
    ImGuiIO &io = ImGui::GetIO();
    const CGSize size = self.view.bounds.size;
    const CGFloat scale = self.metalLayer.contentsScale ?: UIScreen.mainScreen.scale;
    io.DisplaySize = ImVec2(size.width, size.height);
    io.DisplayFramebufferScale = ImVec2(scale, scale);
    io.DeltaTime = self.displayLink.duration > 0 ? (float)self.displayLink.duration : 1.0f/60.0f;

    id<CAMetalDrawable> drawable = [self.metalLayer nextDrawable];
    if (!drawable) return;

    MTLRenderPassDescriptor *pass = [MTLRenderPassDescriptor renderPassDescriptor];
    pass.colorAttachments[0].texture     = drawable.texture;
    pass.colorAttachments[0].loadAction  = MTLLoadActionClear;
    pass.colorAttachments[0].storeAction = MTLStoreActionStore;
    pass.colorAttachments[0].clearColor  = MTLClearColorMake(0, 0, 0, 0); // transparent

    id<MTLCommandBuffer> cmd = [self.queue commandBuffer];
    id<MTLRenderCommandEncoder> enc = [cmd renderCommandEncoderWithDescriptor:pass];

    ImGui_ImplMetal_NewFrame(pass);
    ImGui::NewFrame();
    Menu::Draw();                          // <- your menu
    ImGui::Render();
    ImGui_ImplMetal_RenderDrawData(ImGui::GetDrawData(), cmd, enc);

    [enc endEncoding];
    [cmd presentDrawable:drawable];
    [cmd commit];
}

// ---- touch -> ImGui (single pointer) ------------------------------------

- (void)feedTouch:(UITouch *)t down:(bool)down {
    CGPoint p = [t locationInView:self.view];
    ImGuiIO &io = ImGui::GetIO();
    io.AddMousePosEvent(p.x, p.y);
    io.AddMouseButtonEvent(0, down);
}

- (void)touchesBegan:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event {
    self.touching = true;
    [self feedTouch:touches.anyObject down:true];
}
- (void)touchesMoved:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event {
    [self feedTouch:touches.anyObject down:true];
}
- (void)touchesEnded:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event {
    [self feedTouch:touches.anyObject down:false];
    self.touching = false;
}
- (void)touchesCancelled:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event {
    ImGui::GetIO().AddMouseButtonEvent(0, false);
    self.touching = false;
}

- (void)dealloc {
    [self.displayLink invalidate];
    ImGui_ImplMetal_Shutdown();
    ImGui::DestroyContext();
}

@end
