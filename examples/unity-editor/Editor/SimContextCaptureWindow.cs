// SPDX-License-Identifier: MIT
// Opt-in Unity Editor bridge. No network, source reads, scene writes or background hooks.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using UnityEditor;
using UnityEngine;

namespace SimContext.EditorBridge
{
    [Serializable] public sealed class ProjectInfo
    {
        public string id, name, sdkVersion;
        public bool example;
    }

    [Serializable] public sealed class AssetInfo
    {
        public string guid, path, type;
        public string[] directDependencies;
    }

    [Serializable] public sealed class DocInfo
    {
        public string assetGuid, language, title, excerpt;
    }

    [Serializable] public sealed class ConfigInfo
    {
        public string name = "reviewed-editor-metadata";
        public int tickRate = 20, maxPlayers = 32;
    }

    [Serializable] public sealed class Bounds
    {
        public int min, max;
        public Bounds(int low, int high) { min = low; max = high; }
    }

    [Serializable] public sealed class PolicyInfo
    {
        public Bounds tickRate = new Bounds(1, 1000);
        public Bounds maxPlayers = new Bounds(1, 100000);
    }

    [Serializable] public sealed class ReviewedExport
    {
        public int unityExportVersion = 1;
        public ProjectInfo project;
        public AssetInfo[] assets;
        public DocInfo[] documentation = new DocInfo[0];
        // Compatibility placeholders; never Unity/server runtime settings.
        public ConfigInfo config = new ConfigInfo();
        public PolicyInfo policy = new PolicyInfo();
    }

    [Serializable] public sealed class CaptureEnvelope
    {
        public int editorCaptureVersion = 1;
        public string collector = "simcontext-unity-editor-v1";
        public string dependencyMethod = "AssetDatabase.GetDependencies:false";
        public string editorVersion;
        public ReviewedExport reviewedExport;
    }

    public static class SelectedAssetCollector
    {
        private static readonly Regex GuidPattern = new Regex("^[0-9a-f]{32}$", RegexOptions.CultureInvariant);
        private static readonly Regex ProjectPattern = new Regex("^[a-z0-9][a-z0-9_-]{0,47}$", RegexOptions.CultureInvariant);

        private static bool PortablePath(string path)
        {
            if (String.IsNullOrEmpty(path) || path.Length > 160 ||
                !(path.StartsWith("Assets/", StringComparison.Ordinal) ||
                  path.StartsWith("Packages/", StringComparison.Ordinal))) return false;
            return !path.Any(c => c < 32 || c == 127 || c == '\\' || c == ':' || Char.IsSurrogate(c)) &&
                path.Split('/').All(p => p.Length > 0 && p != "." && p != "..");
        }

        private static string ExistingGuid(string path)
        {
            // Unresolved or non-project built-in references must not be silently dropped.
            // The path is shown locally as a review blocker, never exported.
            if (!PortablePath(path) || AssetDatabase.IsValidFolder(path))
                throw new InvalidOperationException("Unresolved or unsupported asset path: " + path);
            string guid = AssetDatabase.AssetPathToGUID(path, AssetPathToGUIDOptions.OnlyExistingAssets).ToLowerInvariant();
            if (!GuidPattern.IsMatch(guid) || guid.All(c => c == '0'))
                throw new InvalidOperationException("No existing asset GUID: " + path);
            return guid;
        }

        private static string AssetKind(string path)
        {
            if (path.EndsWith(".unity", StringComparison.OrdinalIgnoreCase)) return "scene";
            if (path.EndsWith(".prefab", StringComparison.OrdinalIgnoreCase)) return "prefab";
            if (path.EndsWith(".cs", StringComparison.Ordinal)) return "script";
            Type type = AssetDatabase.GetMainAssetTypeAtPath(path);
            if (type != null && typeof(ScriptableObject).IsAssignableFrom(type)) return "scriptable-object";
            return "asset";
        }

        public static CaptureEnvelope Capture(string[] paths, string id, string name, bool example)
        {
            if (EditorApplication.isCompiling || EditorApplication.isUpdating || EditorApplication.isPlayingOrWillChangePlaymode)
                throw new InvalidOperationException("Wait until the Editor is idle and in edit mode.");
            if (paths == null || paths.Length < 1 || paths.Length > 32)
                throw new InvalidOperationException("Select 1–32 explicit project assets, not folders.");
            if (id == null || !ProjectPattern.IsMatch(id) || id.Any(c => Char.IsControl(c)) || String.IsNullOrWhiteSpace(name) ||
                name.Length > 100 || name.Any(c => Char.IsControl(c)))
                throw new InvalidOperationException("Enter a valid local project ID and name.");
            string version = Application.unityVersion;
            if (!Regex.IsMatch(version, "^[0-9]+\\.[0-9]+\\.[0-9]+[a-zA-Z][0-9]+(?:[a-zA-Z][0-9]+)?$") || version.Length > 32)
                throw new InvalidOperationException("The editor version format is not supported.");
            var seenPaths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var seenGuids = new HashSet<string>(StringComparer.Ordinal);
            var records = new List<AssetInfo>();
            foreach (string path in paths.OrderBy(p => p, StringComparer.Ordinal))
            {
                string guid = ExistingGuid(path);
                if (!seenPaths.Add(path.Normalize(NormalizationForm.FormC)) || !seenGuids.Add(guid))
                    throw new InvalidOperationException("Duplicate selected asset path or GUID.");
                var dependencies = new SortedSet<string>(StringComparer.Ordinal);
                foreach (string dependency in AssetDatabase.GetDependencies(path, false))
                {
                    string dependencyGuid = ExistingGuid(dependency);
                    if (dependencyGuid == guid)
                        throw new InvalidOperationException("Unexpected self reference: " + path);
                    dependencies.Add(dependencyGuid);
                    if (dependencies.Count > 10)
                        throw new InvalidOperationException("More than ten direct dependencies: " + path);
                }
                records.Add(new AssetInfo { guid = guid, path = path, type = AssetKind(path),
                    directDependencies = dependencies.ToArray() });
            }
            return new CaptureEnvelope {
                editorVersion = version, reviewedExport = new ReviewedExport {
                    project = new ProjectInfo { id = id, name = name, sdkVersion = version, example = example },
                    assets = records.OrderBy(a => a.guid, StringComparer.Ordinal).ToArray()
                }
            };
        }

        public static string Encode(CaptureEnvelope value) { return JsonUtility.ToJson(value, true) + "\n"; }

        // Explicit local export only. FileMode.CreateNew prevents accidental overwrite.
        public static void SaveNew(string output, string json)
        {
            if (!output.EndsWith(".json", StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("Choose a new JSON filename.");
            var bytes = new UTF8Encoding(false, true).GetBytes(json);
            if (bytes.Length > 256 * 1024) throw new InvalidOperationException("Capture is too large.");
            using (var file = new FileStream(output, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                file.Write(bytes, 0, bytes.Length);
        }
    }

    public sealed class SimContextCaptureWindow : EditorWindow
    {
        private string id = "unity-project", projectName = "Reviewed Unity project";
        private bool example;
        private string[] selectedPaths = new string[0];
        private string preview, error;
        private int missing;
        private Vector2 scroll;

        [MenuItem("Tools/SimContext/Review selected assets")]
        public static void Open() { GetWindow<SimContextCaptureWindow>("SimContext"); }

        private void OnGUI()
        {
            EditorGUILayout.HelpBox("Select project assets explicitly, preview imported direct dependencies, then export a new local JSON. Nothing is sent to a model.", MessageType.Info);
            id = EditorGUILayout.TextField("Stable project ID", id);
            projectName = EditorGUILayout.TextField("Project label", projectName);
            example = EditorGUILayout.Toggle("Public example", example);
            if (GUILayout.Button("Preview current Project selection"))
            {
                preview = null;
                error = null;
                try
                {
                    selectedPaths = Selection.objects.Select(o => AssetDatabase.GetAssetPath(o)).ToArray();
                    CaptureEnvelope capture = SelectedAssetCollector.Capture(selectedPaths, id, projectName, example);
                    var ids = new HashSet<string>(capture.reviewedExport.assets.Select(a => a.guid));
                    missing = capture.reviewedExport.assets.Sum(a => a.directDependencies.Count(g => !ids.Contains(g)));
                    preview = SelectedAssetCollector.Encode(capture);
                }
                catch (Exception e) { error = e.Message; }
            }
            if (!String.IsNullOrEmpty(error)) EditorGUILayout.HelpBox(error, MessageType.Error);
            if (preview == null) return;
            EditorGUILayout.HelpBox(missing == 0 ? "All reported direct GUIDs are selected. Validate cycles and graph status in the CLI." :
                missing + " unselected direct references. This capture is partial.", missing == 0 ? MessageType.Info : MessageType.Warning);
            scroll = EditorGUILayout.BeginScrollView(scroll, GUILayout.ExpandHeight(true));
            EditorGUILayout.SelectableLabel(preview, EditorStyles.textArea, GUILayout.MinHeight(300),
                GUILayout.Height(Mathf.Clamp(preview.Split('\n').Length * 16f, 300, 20000)));
            EditorGUILayout.EndScrollView();
            if (GUILayout.Button("Save reviewed capture as new file"))
            {
                string destination = EditorUtility.SaveFilePanel("Save reviewed SimContext capture", "", "unity-editor-capture", "json");
                if (String.IsNullOrEmpty(destination)) return;
                try
                {
                    // Re-capture the exact selection and settings after the dialog; reject stale previews.
                    string current = SelectedAssetCollector.Encode(SelectedAssetCollector.Capture(selectedPaths, id, projectName, example));
                    if (!String.Equals(preview, current, StringComparison.Ordinal))
                        throw new InvalidOperationException("Selection metadata or project fields changed; preview again.");
                    SelectedAssetCollector.SaveNew(destination, preview);
                    error = null;
                    ShowNotification(new GUIContent("Capture saved. Validate locally with SimContext."));
                }
                catch (Exception e) { error = e.Message; }
            }
        }
    }
}
