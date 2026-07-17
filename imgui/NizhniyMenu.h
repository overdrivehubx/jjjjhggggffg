//
//  NizhniyMenu.h
//  nizhniy — modern ImGui overlay menu (ESP only)
//
//  Header-only. Self-contained custom theme + widgets + full render.
//  Drop-in: fill a Nizhniy::Settings by reference from your draw loop, call
//  Nizhniy::Render(&open, settings) once per frame, then push the values to
//  your ESP layer. No per-frame heap allocations; animation state lives in the
//  window's own StateStorage so the widget code stays allocation-free.
//

#pragma once

#define IMGUI_DEFINE_MATH_OPERATORS
#include "IMGUI/imgui.h"
#include "IMGUI/imgui_internal.h"

#include <math.h>
#include <float.h>

namespace Nizhniy {

// ─────────────────────────────────────────────────────────────────────────────
//  Shared state
// ─────────────────────────────────────────────────────────────────────────────

// The live accent colour. One function-local static keeps it unique across
// translation units without needing C++17 inline variables.
inline ImVec4 &Accent() { static ImVec4 c = ImVec4(0.49f, 0.36f, 0.98f, 1.0f); return c; }

struct Settings {
    // ── ESP toggles ──────────────────────────────────────────────
    bool  enable      = false;   // master gate
    bool  box         = false;
    bool  line        = false;   // snap line to the box bottom
    bool  healthBar   = false;
    bool  name        = false;
    bool  weapon      = false;
    bool  teamCheck   = true;

    // ── colours (rgb 0..1) ───────────────────────────────────────
    float accent[3]   = {0.49f, 0.36f, 0.98f}; // whole-UI accent
    float colBox[3]   = {1.00f, 1.00f, 1.00f};
    float colLine[3]  = {0.49f, 0.36f, 0.98f};
    float colHp[3]    = {0.20f, 0.90f, 0.35f};
    float colName[3]  = {1.00f, 1.00f, 1.00f};
    float colWeapon[3]= {0.80f, 0.82f, 0.90f};

    // ── misc ─────────────────────────────────────────────────────
    bool  stealth     = false;   // hide overlay from screenshots / recording
    float menuAlpha   = 1.00f;   // 0.5 .. 1.0

    int   tab         = 0;       // active sidebar tab
};

// ─────────────────────────────────────────────────────────────────────────────
//  Small helpers
// ─────────────────────────────────────────────────────────────────────────────

inline ImU32 Col(const ImVec4 &c, float a = 1.0f) {
    return ImGui::GetColorU32(ImVec4(c.x, c.y, c.z, c.w * a));
}
inline ImVec4 WithA(const ImVec4 &c, float a) { return ImVec4(c.x, c.y, c.z, a); }

// A larger glyph pull from the default atlas, used for the logo / section marks.
inline ImFont *BigFont() { return ImGui::GetIO().Fonts->Fonts[0]; }

// ─────────────────────────────────────────────────────────────────────────────
//  Theme
// ─────────────────────────────────────────────────────────────────────────────

inline void ApplyTheme(const ImVec4 &accent) {
    Accent() = accent;
    ImGuiStyle &s = ImGui::GetStyle();

    const ImVec4 bg      = ImVec4(0.055f, 0.060f, 0.078f, 1.0f);
    const ImVec4 panel   = ImVec4(0.098f, 0.106f, 0.133f, 1.0f);
    const ImVec4 panelHi = ImVec4(0.137f, 0.149f, 0.184f, 1.0f);
    const ImVec4 border  = ImVec4(0.160f, 0.172f, 0.212f, 1.0f);
    const ImVec4 text    = ImVec4(0.902f, 0.913f, 0.949f, 1.0f);
    const ImVec4 textDim = ImVec4(0.470f, 0.494f, 0.560f, 1.0f);

    ImVec4 *c = s.Colors;
    c[ImGuiCol_Text]                 = text;
    c[ImGuiCol_TextDisabled]         = textDim;
    c[ImGuiCol_WindowBg]             = bg;
    c[ImGuiCol_ChildBg]              = ImVec4(0, 0, 0, 0);
    c[ImGuiCol_PopupBg]              = ImVec4(0.078f, 0.086f, 0.110f, 0.98f);
    c[ImGuiCol_Border]               = border;
    c[ImGuiCol_BorderShadow]         = ImVec4(0, 0, 0, 0);
    c[ImGuiCol_FrameBg]              = panel;
    c[ImGuiCol_FrameBgHovered]       = panelHi;
    c[ImGuiCol_FrameBgActive]        = panelHi;
    c[ImGuiCol_TitleBg]              = bg;
    c[ImGuiCol_TitleBgActive]        = bg;
    c[ImGuiCol_CheckMark]            = accent;
    c[ImGuiCol_SliderGrab]           = accent;
    c[ImGuiCol_SliderGrabActive]     = ImVec4(accent.x * 1.15f, accent.y * 1.15f, accent.z * 1.15f, 1.0f);
    c[ImGuiCol_Button]               = panel;
    c[ImGuiCol_ButtonHovered]        = panelHi;
    c[ImGuiCol_ButtonActive]         = WithA(accent, 0.60f);
    c[ImGuiCol_Header]               = WithA(accent, 0.28f);
    c[ImGuiCol_HeaderHovered]        = WithA(accent, 0.40f);
    c[ImGuiCol_HeaderActive]         = WithA(accent, 0.55f);
    c[ImGuiCol_Separator]            = border;
    c[ImGuiCol_SeparatorHovered]     = WithA(accent, 0.50f);
    c[ImGuiCol_SeparatorActive]      = accent;
    c[ImGuiCol_ResizeGrip]           = ImVec4(0, 0, 0, 0);
    c[ImGuiCol_ScrollbarBg]          = ImVec4(0, 0, 0, 0);
    c[ImGuiCol_ScrollbarGrab]        = border;
    c[ImGuiCol_ScrollbarGrabHovered] = panelHi;
    c[ImGuiCol_ScrollbarGrabActive]  = accent;

    s.WindowRounding    = 16.0f;
    s.ChildRounding     = 11.0f;
    s.FrameRounding     = 8.0f;
    s.GrabRounding      = 8.0f;
    s.PopupRounding     = 8.0f;
    s.ScrollbarRounding = 8.0f;
    s.WindowBorderSize  = 0.0f;
    s.ChildBorderSize   = 0.0f;
    s.FrameBorderSize   = 0.0f;
    s.PopupBorderSize   = 0.0f;
    s.WindowPadding     = ImVec2(0, 0);
    s.FramePadding      = ImVec2(11, 8);
    s.ItemSpacing       = ImVec2(9, 9);
    s.ItemInnerSpacing  = ImVec2(8, 6);
    s.ScrollbarSize     = 9.0f;
    s.GrabMinSize       = 16.0f;
    s.TouchExtraPadding = ImVec2(6, 6);
    s.AntiAliasedLines  = true;
    s.AntiAliasedFill   = true;
}

// ─────────────────────────────────────────────────────────────────────────────
//  Custom widgets
// ─────────────────────────────────────────────────────────────────────────────

// Per-id animation value in [0..1], eased toward `target`. Allocation-free.
inline float Anim(ImGuiID id, float target, float speed = 9.0f) {
    ImGuiWindow *w = ImGui::GetCurrentWindow();
    ImGuiContext &g = *ImGui::GetCurrentContext();
    float t = w->StateStorage.GetFloat(id, target);
    float dt = g.IO.DeltaTime > 0.0f ? g.IO.DeltaTime : (1.0f / 60.0f);
    float step = dt * speed;
    if (t < target) t = ImMin(t + step, target);
    else if (t > target) t = ImMax(t - step, target);
    w->StateStorage.SetFloat(id, t);
    return t;
}

// Full-width row: label on the left, animated pill toggle on the right.
inline bool Toggle(const char *label, bool *v) {
    ImGuiWindow *w = ImGui::GetCurrentWindow();
    if (w->SkipItems) return false;
    ImGuiContext &g = *ImGui::GetCurrentContext();
    const ImGuiStyle &style = g.Style;
    const ImGuiID id = w->GetID(label);

    const float h = ImGui::GetFrameHeight() * 0.92f;
    const float pillW = h * 1.85f;
    const ImVec2 labelSize = ImGui::CalcTextSize(label, NULL, true);

    const ImVec2 pos = w->DC.CursorPos;
    const float rowW = ImGui::GetContentRegionAvail().x;
    const ImRect row(pos, ImVec2(pos.x + rowW, pos.y + h));
    ImGui::ItemSize(row, style.FramePadding.y);
    if (!ImGui::ItemAdd(row, id)) return false;

    bool hovered = false, held = false;
    bool pressed = ImGui::ButtonBehavior(row, id, &hovered, &held);
    if (pressed) { *v = !*v; ImGui::MarkItemEdited(id); }

    const float t = Anim(id, *v ? 1.0f : 0.0f);
    const ImVec4 accent = Accent();
    ImDrawList *dl = w->DrawList;

    // label
    dl->AddText(ImVec2(pos.x, pos.y + (h - labelSize.y) * 0.5f),
                Col(ImLerp(ImVec4(0.62f, 0.65f, 0.72f, 1.0f), ImVec4(0.92f, 0.93f, 0.96f, 1.0f), t)),
                label);

    // pill track
    const float th = h * 0.62f;
    const float ty = pos.y + (h - th) * 0.5f;
    const ImVec2 t0(pos.x + rowW - pillW, ty);
    const ImVec2 t1(pos.x + rowW, ty + th);
    const ImVec4 offCol(0.180f, 0.196f, 0.243f, 1.0f);
    dl->AddRectFilled(t0, t1, Col(ImLerp(offCol, accent, t)), th * 0.5f);

    // knob (+ soft glow when active)
    const float pad = th * 0.16f;
    const float kr  = th * 0.5f - pad;
    const float kx  = ImLerp(t0.x + pad + kr, t1.x - pad - kr, t);
    const float ky  = ty + th * 0.5f;
    if (t > 0.02f)
        dl->AddCircleFilled(ImVec2(kx, ky), kr + 3.0f, Col(accent, 0.30f * t), 24);
    dl->AddCircleFilled(ImVec2(kx, ky), kr, Col(ImVec4(1, 1, 1, 1)), 24);
    return pressed;
}

// Vertical sidebar entry with an animated accent pill + left edge bar.
inline bool NavItem(const char *label, bool selected) {
    ImGuiWindow *w = ImGui::GetCurrentWindow();
    if (w->SkipItems) return false;
    ImGuiContext &g = *ImGui::GetCurrentContext();
    const ImGuiID id = w->GetID(label);

    const float rowW = ImGui::GetContentRegionAvail().x;
    const float h = ImGui::GetFrameHeight() + 8.0f;
    const ImVec2 pos = w->DC.CursorPos;
    const ImRect row(pos, ImVec2(pos.x + rowW, pos.y + h));
    ImGui::ItemSize(row, 0.0f);
    if (!ImGui::ItemAdd(row, id)) return false;

    bool hovered = false, held = false;
    bool pressed = ImGui::ButtonBehavior(row, id, &hovered, &held);

    const float t = Anim(id, selected ? 1.0f : (hovered ? 0.45f : 0.0f), 12.0f);
    const ImVec4 accent = Accent();
    ImDrawList *dl = w->DrawList;

    if (t > 0.01f)
        dl->AddRectFilled(pos, ImVec2(pos.x + rowW, pos.y + h),
                          Col(accent, 0.14f * t), 9.0f);
    if (selected) {
        const float barH = h * 0.5f;
        dl->AddRectFilled(ImVec2(pos.x, pos.y + (h - barH) * 0.5f),
                          ImVec2(pos.x + 3.0f, pos.y + (h + barH) * 0.5f),
                          Col(accent), 2.0f);
    }

    const ImVec2 ts = ImGui::CalcTextSize(label);
    dl->AddText(ImVec2(pos.x + 16.0f, pos.y + (h - ts.y) * 0.5f),
                Col(ImLerp(ImVec4(0.60f, 0.63f, 0.71f, 1.0f), ImVec4(0.94f, 0.95f, 0.98f, 1.0f), t)),
                label);
    return pressed;
}

// Section caption + hairline, used inside content cards.
inline void SectionLabel(const char *text) {
    ImGuiWindow *w = ImGui::GetCurrentWindow();
    ImDrawList *dl = w->DrawList;
    const ImVec2 p = w->DC.CursorPos;
    dl->AddRectFilled(ImVec2(p.x, p.y + 1.0f), ImVec2(p.x + 3.0f, p.y + 12.0f), Col(Accent()), 1.5f);
    ImGui::SetCursorPosX(ImGui::GetCursorPosX() + 11.0f);
    ImGui::TextColored(ImVec4(0.62f, 0.65f, 0.73f, 1.0f), "%s", text);
    ImGui::Spacing();
}

// Card container: a rounded, padded panel filling the remaining content area.
inline void BeginCard(const char *id, float padding = 14.0f) {
    ImGui::PushStyleVar(ImGuiStyleVar_ChildRounding, 11.0f);
    ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, ImVec2(padding, padding));
    ImGui::PushStyleColor(ImGuiCol_ChildBg, ImGui::GetStyle().Colors[ImGuiCol_FrameBg]);
    ImGui::BeginChild(id, ImVec2(0, 0), true,
                      ImGuiWindowFlags_NoScrollbar | ImGuiWindowFlags_AlwaysUseWindowPadding);
    ImGui::PushStyleVar(ImGuiStyleVar_ItemSpacing, ImVec2(9, 11));
}
inline void EndCard() {
    ImGui::PopStyleVar();          // ItemSpacing
    ImGui::EndChild();
    ImGui::PopStyleColor();        // ChildBg
    ImGui::PopStyleVar(2);         // WindowPadding + ChildRounding
}

// Compact swatch + label colour picker row (no free-text inputs).
inline void ColorRow(const char *label, float col[3]) {
    ImGuiColorEditFlags f = ImGuiColorEditFlags_NoInputs | ImGuiColorEditFlags_NoAlpha |
                            ImGuiColorEditFlags_AlphaBar | ImGuiColorEditFlags_PickerHueBar;
    ImGui::ColorEdit3(label, col, f);
}

// ─────────────────────────────────────────────────────────────────────────────
//  Content tabs
// ─────────────────────────────────────────────────────────────────────────────

inline void TabESP(Settings &s) {
    BeginCard("##card_esp");
    SectionLabel("PLAYER ESP");
    Toggle("Master Enable", &s.enable);
    Toggle("Box",           &s.box);
    Toggle("Snap Line",     &s.line);
    Toggle("Health Bar",    &s.healthBar);
    ImGui::Spacing();
    SectionLabel("INFO");
    Toggle("Nickname",      &s.name);
    Toggle("Weapon",        &s.weapon);
    ImGui::Spacing();
    SectionLabel("FILTER");
    Toggle("Team Check",    &s.teamCheck);
    EndCard();
}

inline void TabColors(Settings &s) {
    BeginCard("##card_colors");
    SectionLabel("THEME");
    ColorRow("Accent", s.accent);
    ImGui::TextDisabled("Recolours the whole interface live");
    ImGui::Spacing();
    SectionLabel("ESP ELEMENTS");
    ColorRow("Box",       s.colBox);
    ColorRow("Snap Line", s.colLine);
    ColorRow("Health",    s.colHp);
    ColorRow("Nickname",  s.colName);
    ColorRow("Weapon",    s.colWeapon);
    EndCard();
}

inline void TabConfig(Settings &s) {
    BeginCard("##card_config");
    SectionLabel("PRIVACY");
    Toggle("Stealth (hide from capture)", &s.stealth);
    ImGui::TextDisabled("Removes menu + ESP from screenshots and screen recording");
    ImGui::Spacing();
    SectionLabel("INTERFACE");
    ImGui::TextColored(ImVec4(0.62f, 0.65f, 0.73f, 1.0f), "Menu opacity");
    ImGui::SetNextItemWidth(-1.0f);
    ImGui::SliderFloat("##alpha", &s.menuAlpha, 0.50f, 1.00f, "%.2f");
    ImGui::Spacing();
    SectionLabel("ABOUT");
    ImGui::TextDisabled("nizhniy · external ESP");
    ImGui::TextDisabled("hold to drag from the title bar");
    EndCard();
}

// ─────────────────────────────────────────────────────────────────────────────
//  Main window
// ─────────────────────────────────────────────────────────────────────────────

// Returns the current window rect (view-local) so the host can gate touches.
inline ImRect Render(bool *p_open, Settings &s) {
    ApplyTheme(ImVec4(s.accent[0], s.accent[1], s.accent[2], 1.0f));
    const ImVec4 accent = Accent();
    ImGuiIO &io = ImGui::GetIO();

    const float W = 560.0f, H = 372.0f;
    const float navW = 152.0f;
    const float headH = 56.0f;

    ImGui::SetNextWindowSize(ImVec2(W, H), ImGuiCond_Always);
    ImGui::SetNextWindowPos(ImVec2(io.DisplaySize.x * 0.5f, io.DisplaySize.y * 0.5f),
                            ImGuiCond_FirstUseEver, ImVec2(0.5f, 0.5f));
    ImGui::SetNextWindowBgAlpha(s.menuAlpha);

    ImGuiWindowFlags flags = ImGuiWindowFlags_NoTitleBar | ImGuiWindowFlags_NoCollapse |
                             ImGuiWindowFlags_NoResize   | ImGuiWindowFlags_NoScrollbar |
                             ImGuiWindowFlags_NoScrollWithMouse | ImGuiWindowFlags_NoSavedSettings;

    ImGui::PushStyleVar(ImGuiStyleVar_WindowPadding, ImVec2(0, 0));
    ImGui::Begin("nizhniy##root", p_open, flags);

    ImDrawList *dl = ImGui::GetWindowDrawList();
    const ImVec2 wp = ImGui::GetWindowPos();
    const ImVec2 ws = ImGui::GetWindowSize();
    const ImVec2 wend(wp.x + ws.x, wp.y + ws.y);

    // Background: the window's own rounded fill is the dark base; a slightly
    // lighter header panel (top corners rounded only) fakes depth without
    // squaring the corners, then a 1px border keeps the edge crisp.
    dl->AddRectFilled(wp, ImVec2(wend.x, wp.y + headH),
                      Col(ImVec4(0.090f, 0.098f, 0.126f, 1.0f), s.menuAlpha),
                      16.0f, ImDrawFlags_RoundCornersTop);
    dl->AddRect(wp, wend, Col(ImVec4(0.17f, 0.18f, 0.23f, 1.0f), s.menuAlpha),
                16.0f, ImDrawFlags_RoundCornersAll, 1.2f);

    // ── header ───────────────────────────────────────────────────
    dl->AddText(BigFont(), 26.0f, ImVec2(wp.x + 20.0f, wp.y + 13.0f), Col(accent), "nizhniy");
    const ImVec2 logoSz = BigFont()->CalcTextSizeA(26.0f, FLT_MAX, 0.0f, "nizhniy");
    dl->AddText(BigFont(), 12.0f, ImVec2(wp.x + 24.0f + logoSz.x, wp.y + 27.0f),
                Col(ImVec4(0.45f, 0.48f, 0.55f, 1.0f)), "ESP");
    // header hairline with an accent segment under the logo
    const float hy = wp.y + headH - 1.0f;
    dl->AddLine(ImVec2(wp.x, hy), ImVec2(wend.x, hy), Col(ImVec4(0.15f, 0.16f, 0.20f, 1.0f)), 1.0f);
    dl->AddLine(ImVec2(wp.x + 20.0f, hy), ImVec2(wp.x + 20.0f + logoSz.x, hy), Col(accent), 2.0f);

    // status pill (right side of header)
    {
        const bool on = s.enable && (s.box || s.line || s.healthBar || s.name || s.weapon);
        const char *txt = on ? "ACTIVE" : "IDLE";
        const ImVec2 tsz = ImGui::CalcTextSize(txt);
        const ImVec2 pillEnd(wend.x - 18.0f, wp.y + 20.0f + tsz.y + 8.0f);
        const ImVec2 pillPos(pillEnd.x - tsz.x - 26.0f, wp.y + 18.0f);
        const ImVec4 dotc = on ? ImVec4(0.25f, 0.85f, 0.45f, 1.0f) : ImVec4(0.5f, 0.53f, 0.6f, 1.0f);
        dl->AddRectFilled(pillPos, pillEnd, Col(ImVec4(0.12f, 0.13f, 0.16f, 1.0f)), 9.0f);
        dl->AddCircleFilled(ImVec2(pillPos.x + 12.0f, (pillPos.y + pillEnd.y) * 0.5f), 3.5f, Col(dotc), 16);
        dl->AddText(ImVec2(pillPos.x + 20.0f, pillPos.y + 4.0f), Col(dotc), txt);
    }

    // Invisible drag handle across the header so the whole title bar moves the window.
    ImGui::SetCursorPos(ImVec2(0, 0));
    ImGui::InvisibleButton("##drag", ImVec2(ws.x - 120.0f, headH));
    if (ImGui::IsItemActive() && ImGui::IsMouseDragging(0)) {
        ImGui::SetWindowPos(ImVec2(wp.x + io.MouseDelta.x, wp.y + io.MouseDelta.y));
    }

    // ── sidebar ──────────────────────────────────────────────────
    ImGui::SetCursorPos(ImVec2(10.0f, headH + 8.0f));
    ImGui::PushStyleVar(ImGuiStyleVar_ItemSpacing, ImVec2(0, 6));
    ImGui::BeginChild("##nav", ImVec2(navW - 10.0f, ws.y - headH - 16.0f), false,
                      ImGuiWindowFlags_NoScrollbar);
    static const char *tabs[] = {"Player ESP", "Colors", "Config"};
    for (int i = 0; i < 3; ++i)
        if (NavItem(tabs[i], s.tab == i)) s.tab = i;
    ImGui::EndChild();
    ImGui::PopStyleVar();

    // vertical divider
    dl->AddLine(ImVec2(wp.x + navW, wp.y + headH + 6.0f), ImVec2(wp.x + navW, wend.y - 10.0f),
                Col(ImVec4(0.14f, 0.15f, 0.19f, 1.0f)), 1.0f);

    // ── content ──────────────────────────────────────────────────
    ImGui::SetCursorPos(ImVec2(navW + 12.0f, headH + 8.0f));
    ImGui::PushStyleVar(ImGuiStyleVar_ItemSpacing, ImVec2(9, 10));
    ImGui::BeginChild("##content", ImVec2(ws.x - navW - 24.0f, ws.y - headH - 18.0f), false);
    switch (s.tab) {
        case 0: TabESP(s);    break;
        case 1: TabColors(s); break;
        default: TabConfig(s); break;
    }
    ImGui::EndChild();
    ImGui::PopStyleVar();

    ImRect rect(wp, wend);
    ImGui::End();
    ImGui::PopStyleVar();
    return rect;
}

} // namespace Nizhniy
