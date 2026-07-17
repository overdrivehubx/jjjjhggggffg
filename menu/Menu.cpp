// Menu.cpp — stylish, low-overhead ImGui menu template.
// Tabs are intentionally empty ("Main" / "Settings") so you can drop in
// whatever widgets you want. The "Theme" tab gives live color control.
#include "Menu.h"
#include "Theme.h"

#include "imgui.h"
#include <cmath>

namespace Menu {

static bool  g_open      = true;
static float g_anim      = 0.0f; // 0..1 open/close animation factor

// ---- small helpers -------------------------------------------------------

// Centered, spaced section title with a subtle underline.
static void SectionTitle(const char* label) {
    ImGui::Spacing();
    ImGui::PushStyleColor(ImGuiCol_Text, ImGui::GetStyle().Colors[ImGuiCol_TextDisabled]);
    ImGui::TextUnformatted(label);
    ImGui::PopStyleColor();
    ImGui::Separator();
    ImGui::Spacing();
}

// A card/child region for grouping content nicely.
static bool BeginCard(const char* id, float height = 0.0f) {
    return ImGui::BeginChild(id, ImVec2(0, height), true,
                             ImGuiWindowFlags_NoScrollbar);
}
static void EndCard() { ImGui::EndChild(); }

// ---- tabs ----------------------------------------------------------------

static void TabMain() {
    SectionTitle("MAIN");
    if (BeginCard("##main_card", 0)) {
        ImGui::TextDisabled("Empty — add your widgets here.");
        // Example placeholders (delete freely):
        // static bool feature = false; ImGui::Checkbox("Feature", &feature);
        // static float value = 0.5f;   ImGui::SliderFloat("Value", &value, 0, 1);
    }
    EndCard();
}

static void TabSettings() {
    SectionTitle("SETTINGS");
    if (BeginCard("##settings_card", 0)) {
        ImGui::TextDisabled("Empty — add your settings here.");
    }
    EndCard();
}

static void TabTheme() {
    Theme::Settings& s = Theme::Get();
    bool colorsChanged = false;
    bool geomChanged   = false;

    const ImGuiColorEditFlags cf = ImGuiColorEditFlags_NoInputs |
                                   ImGuiColorEditFlags_AlphaBar |
                                   ImGuiColorEditFlags_DisplayHex;

    SectionTitle("COLORS");
    if (BeginCard("##theme_colors", 0)) {
        colorsChanged |= ImGui::ColorEdit4("Accent",     (float*)&s.accent,   cf);
        colorsChanged |= ImGui::ColorEdit4("Accent (hi)",(float*)&s.accentHi, cf);
        colorsChanged |= ImGui::ColorEdit4("Background",  (float*)&s.base,     cf);
        colorsChanged |= ImGui::ColorEdit4("Panel",       (float*)&s.panel,    cf);
        colorsChanged |= ImGui::ColorEdit4("Text",        (float*)&s.text,     cf);
    }
    EndCard();

    ImGui::Spacing();
    SectionTitle("SHAPE");
    if (BeginCard("##theme_shape", 0)) {
        geomChanged   |= ImGui::SliderFloat("Rounding", &s.rounding, 0.0f, 18.0f, "%.0f");
        colorsChanged |= ImGui::SliderFloat("Opacity",  &s.alpha,    0.30f, 1.00f, "%.2f");
        ImGui::SliderFloat("UI Scale", &s.scale, 0.85f, 1.60f, "%.2f");
    }
    EndCard();

    ImGui::Spacing();
    if (ImGui::Button("Reset to defaults", ImVec2(-1, 0))) {
        s = Theme::Settings{};
        colorsChanged = geomChanged = true;
    }

    if (geomChanged)   Theme::SyncGeometry();
    if (colorsChanged) Theme::SyncAccent();
}

// ---- entry point ---------------------------------------------------------

void Draw() {
    // Smooth open/close without spiking the CPU.
    const float dt = ImGui::GetIO().DeltaTime;
    g_anim += ((g_open ? 1.0f : 0.0f) - g_anim) * (1.0f - std::exp(-14.0f * dt));
    if (g_anim < 0.001f) return; // fully closed → skip drawing entirely

    ImGui::GetIO().FontGlobalScale = Theme::Get().scale;

    const float ease = g_anim * g_anim * (3.0f - 2.0f * g_anim); // smoothstep
    ImGui::SetNextWindowBgAlpha(Theme::Get().alpha * ease);
    ImGui::PushStyleVar(ImGuiStyleVar_Alpha, ease);

    ImGui::SetNextWindowSize(ImVec2(360, 460), ImGuiCond_FirstUseEver);
    ImGui::SetNextWindowPos(ImVec2(40, 90), ImGuiCond_FirstUseEver);

    ImGuiWindowFlags flags = ImGuiWindowFlags_NoCollapse |
                             ImGuiWindowFlags_NoScrollbar;

    if (ImGui::Begin("  External Menu  ", nullptr, flags)) {
        if (ImGui::BeginTabBar("##tabs", ImGuiTabBarFlags_FittingPolicyResizeDown)) {
            if (ImGui::BeginTabItem("Main"))     { TabMain();     ImGui::EndTabItem(); }
            if (ImGui::BeginTabItem("Settings")) { TabSettings(); ImGui::EndTabItem(); }
            if (ImGui::BeginTabItem("Theme"))    { TabTheme();    ImGui::EndTabItem(); }
            ImGui::EndTabBar();
        }

        // Footer.
        ImGui::Spacing();
        ImGui::Separator();
        ImGui::PushStyleColor(ImGuiCol_Text, ImGui::GetStyle().Colors[ImGuiCol_TextDisabled]);
        ImGui::Text("%.0f FPS", ImGui::GetIO().Framerate);
        ImGui::PopStyleColor();
    }
    ImGui::End();

    ImGui::PopStyleVar();
}

void Toggle()    { g_open = !g_open; }
bool IsOpen()    { return g_open; }

} // namespace Menu
