// Theme.h — modern, touch-friendly ImGui theme with a live-adjustable accent.
// Pure ImGui: no backend dependencies. Call Theme::Apply() once after
// ImGui::CreateContext(), then Theme::SyncAccent() whenever colors change.
#pragma once

#include "imgui.h"

namespace Theme {

// All user-tunable values live here so the "Theme" tab can edit them live.
struct Settings {
    ImVec4 accent   = ImVec4(0.36f, 0.52f, 1.00f, 1.00f); // primary highlight
    ImVec4 accentHi = ImVec4(0.46f, 0.62f, 1.00f, 1.00f); // hover/active
    ImVec4 base     = ImVec4(0.09f, 0.10f, 0.13f, 1.00f); // window background
    ImVec4 panel    = ImVec4(0.13f, 0.14f, 0.18f, 1.00f); // frames / children
    ImVec4 text     = ImVec4(0.92f, 0.93f, 0.96f, 1.00f); // primary text

    float  rounding = 8.0f;   // corner rounding
    float  alpha    = 0.97f;  // overall window opacity
    float  scale    = 1.0f;   // global UI scale (touch screens like ~1.15)
};

inline Settings& Get() { static Settings s; return s; }

// Recompute accent-driven colors from a single accent value.
inline void SyncAccent() {
    Settings& s = Get();
    ImGuiStyle& st = ImGui::GetStyle();
    ImVec4* c = st.Colors;

    const ImVec4 a  = s.accent;
    const ImVec4 ah = s.accentHi;
    auto dim = [](ImVec4 v, float m) { return ImVec4(v.x*m, v.y*m, v.z*m, v.w); };
    auto fade = [](ImVec4 v, float alpha) { return ImVec4(v.x, v.y, v.z, alpha); };

    c[ImGuiCol_Text]                 = s.text;
    c[ImGuiCol_TextDisabled]         = ImVec4(0.45f, 0.47f, 0.52f, 1.00f);
    c[ImGuiCol_WindowBg]             = fade(s.base, s.alpha);
    c[ImGuiCol_ChildBg]              = fade(s.panel, 0.55f);
    c[ImGuiCol_PopupBg]              = fade(dim(s.base, 0.85f), 0.98f);
    c[ImGuiCol_Border]               = ImVec4(1.00f, 1.00f, 1.00f, 0.06f);
    c[ImGuiCol_BorderShadow]         = ImVec4(0.00f, 0.00f, 0.00f, 0.00f);
    c[ImGuiCol_FrameBg]              = s.panel;
    c[ImGuiCol_FrameBgHovered]       = dim(s.panel, 1.35f);
    c[ImGuiCol_FrameBgActive]        = dim(s.panel, 1.60f);
    c[ImGuiCol_TitleBg]              = dim(s.base, 0.75f);
    c[ImGuiCol_TitleBgActive]        = dim(s.base, 0.75f);
    c[ImGuiCol_TitleBgCollapsed]     = dim(s.base, 0.75f);
    c[ImGuiCol_MenuBarBg]            = dim(s.base, 0.85f);
    c[ImGuiCol_ScrollbarBg]          = ImVec4(0.00f, 0.00f, 0.00f, 0.00f);
    c[ImGuiCol_ScrollbarGrab]        = dim(s.panel, 1.8f);
    c[ImGuiCol_ScrollbarGrabHovered] = a;
    c[ImGuiCol_ScrollbarGrabActive]  = ah;
    c[ImGuiCol_CheckMark]            = a;
    c[ImGuiCol_SliderGrab]           = a;
    c[ImGuiCol_SliderGrabActive]     = ah;
    c[ImGuiCol_Button]               = fade(a, 0.20f);
    c[ImGuiCol_ButtonHovered]        = fade(a, 0.40f);
    c[ImGuiCol_ButtonActive]         = a;
    c[ImGuiCol_Header]               = fade(a, 0.28f);
    c[ImGuiCol_HeaderHovered]        = fade(a, 0.45f);
    c[ImGuiCol_HeaderActive]         = fade(a, 0.65f);
    c[ImGuiCol_Separator]            = ImVec4(1.00f, 1.00f, 1.00f, 0.08f);
    c[ImGuiCol_SeparatorHovered]     = a;
    c[ImGuiCol_SeparatorActive]      = ah;
    c[ImGuiCol_ResizeGrip]           = fade(a, 0.20f);
    c[ImGuiCol_ResizeGripHovered]    = fade(a, 0.50f);
    c[ImGuiCol_ResizeGripActive]     = a;
    c[ImGuiCol_Tab]                  = ImVec4(0.00f, 0.00f, 0.00f, 0.00f);
    c[ImGuiCol_TabHovered]           = fade(a, 0.35f);
    c[ImGuiCol_TabActive]            = fade(a, 0.55f);
    c[ImGuiCol_TabUnfocused]         = ImVec4(0.00f, 0.00f, 0.00f, 0.00f);
    c[ImGuiCol_TabUnfocusedActive]   = fade(a, 0.30f);
    c[ImGuiCol_PlotLines]            = a;
    c[ImGuiCol_PlotHistogram]        = a;
    c[ImGuiCol_TextSelectedBg]       = fade(a, 0.35f);
    c[ImGuiCol_NavHighlight]         = a;
}

// One-time geometry + first color sync.
inline void Apply() {
    Settings& s = Get();
    ImGuiStyle& st = ImGui::GetStyle();

    st.WindowPadding     = ImVec2(14, 14);
    st.FramePadding      = ImVec2(12, 8);   // roomy for touch
    st.ItemSpacing       = ImVec2(10, 9);
    st.ItemInnerSpacing  = ImVec2(8, 6);
    st.CellPadding       = ImVec2(8, 6);
    st.ScrollbarSize     = 12.0f;
    st.GrabMinSize       = 14.0f;

    st.WindowBorderSize  = 1.0f;
    st.ChildBorderSize   = 1.0f;
    st.PopupBorderSize   = 1.0f;
    st.FrameBorderSize   = 0.0f;

    st.WindowRounding    = s.rounding;
    st.ChildRounding     = s.rounding;
    st.FrameRounding     = s.rounding * 0.75f;
    st.PopupRounding     = s.rounding;
    st.GrabRounding      = s.rounding * 0.75f;
    st.ScrollbarRounding = s.rounding;
    st.TabRounding       = s.rounding * 0.75f;

    st.WindowTitleAlign  = ImVec2(0.5f, 0.5f);
    st.ButtonTextAlign   = ImVec2(0.5f, 0.5f);
    st.WindowMenuButtonPosition = ImGuiDir_None;

    st.Alpha             = 1.0f; // per-window alpha handled via WindowBg
    st.AntiAliasedLines  = true;
    st.AntiAliasedFill   = true;

    SyncAccent();
}

// Re-apply geometry that depends on live-editable settings (rounding/scale).
inline void SyncGeometry() {
    Settings& s = Get();
    ImGuiStyle& st = ImGui::GetStyle();
    st.WindowRounding    = s.rounding;
    st.ChildRounding     = s.rounding;
    st.FrameRounding     = s.rounding * 0.75f;
    st.PopupRounding     = s.rounding;
    st.GrabRounding      = s.rounding * 0.75f;
    st.ScrollbarRounding = s.rounding;
    st.TabRounding       = s.rounding * 0.75f;
}

} // namespace Theme
