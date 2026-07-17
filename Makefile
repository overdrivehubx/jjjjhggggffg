ARCHS := arm64
TARGET := iphone:clang:16.5:14.0
INSTALL_TARGET_PROCESSES := nizhniy

include $(THEOS)/makefiles/common.mk

APPLICATION_NAME := nizhniy



nizhniy_USE_MODULES := 0
nizhniy_FILES += $(wildcard objc_base/*.mm objc_base/*.m)
nizhniy_FILES += $(wildcard cheat/*.mm cheat/*.m)
nizhniy_FILES += imgui/ImGuiDrawView.mm
nizhniy_FILES += imgui/ESPImGuiView.mm
nizhniy_FILES += $(wildcard imgui/IMGUI/*.cpp)
nizhniy_FILES += $(wildcard imgui/IMGUI/*.mm)
nizhniy_FILES += $(wildcard esp/helpers/*.mm)
nizhniy_FILES += $(wildcard esp/unity_api/*.mm)
nizhniy_CFLAGS += -fobjc-arc -Wno-unused-function -Wno-deprecated-declarations -Wno-unused-variable -Wno-unused-value -Wno-module-import-in-extern-c -Wno-mismatched-return-types
nizhniy_CFLAGS += -Iinclude
nizhniy_CFLAGS += -Iimgui
nizhniy_CFLAGS += -Iesp
nizhniy_CFLAGS += -include hud-prefix.pch
nizhniy_CCFLAGS += -DNOTIFY_LAUNCHED_HUD=\"ch.xxtou.notification.hud.launched\"
nizhniy_CCFLAGS += -DNOTIFY_DISMISSAL_HUD=\"ch.xxtou.notification.hud.dismissal\"
nizhniy_CCFLAGS += -DNOTIFY_RELOAD_HUD=\"ch.xxtou.notification.hud.reload\"
nizhniy_CCFLAGS += -DNOTIFY_RELOAD_APP=\"ch.xxtou.notification.app.reload\"
nizhniy_CCFLAGS += -std=c++17
MainApplication.mm_CCFLAGS += -std=c++14
nizhniy_FRAMEWORKS += CoreGraphics QuartzCore UIKit Foundation Metal MetalKit
nizhniy_PRIVATE_FRAMEWORKS += BackBoardServices GraphicsServices IOKit SpringBoardServices


TARGET_CODESIGN_FLAGS = -Sent.plist

include $(THEOS_MAKE_PATH)/application.mk

after-stage::
	$(ECHO_NOTHING)mkdir -p packages $(THEOS_STAGING_DIR)/Payload$(ECHO_END)
	$(ECHO_NOTHING)cp -rp $(THEOS_STAGING_DIR)/Applications/nizhniy.app $(THEOS_STAGING_DIR)/Payload$(ECHO_END)
	$(ECHO_NOTHING)cd $(THEOS_STAGING_DIR); zip -qr nizhniy.tipa Payload; cd -;$(ECHO_END)
	$(ECHO_NOTHING)mv $(THEOS_STAGING_DIR)/nizhniy.tipa packages/nizhniy.tipa $(ECHO_END)



