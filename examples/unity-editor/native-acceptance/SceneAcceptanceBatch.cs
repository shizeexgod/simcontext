// SPDX-License-Identifier: MIT
// Runs only in a newly prepared disposable scene/prefab fixture.
using System;
using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using SimContext.EditorBridge;

namespace SimContext.NativeAcceptance
{
    public static class SceneAcceptanceBatch
    {
        private const string Root = "Assets/SimContextNativeFixture/";
        private const string Data = Root + "Data/";
        private const string ProjectId = "unity-native-scene-acceptance";
        private const string ProjectName = "Authored Unity scene and prefab fixture";

        private static void Capture(string output, string filename, string[] selected)
        {
            SelectedAssetCollector.SaveNew(Path.Combine(output, filename),
                SelectedAssetCollector.Encode(SelectedAssetCollector.Capture(selected, ProjectId, ProjectName, true)));
        }

        public static void Run()
        {
            string project = Path.GetFullPath(Path.Combine(Application.dataPath, ".."));
            string token = Environment.GetEnvironmentVariable("SIMCONTEXT_UNITY_FIXTURE_TOKEN");
            string marker = Path.Combine(project, "simcontext-native-fixture.marker");
            string output = Environment.GetEnvironmentVariable("SIMCONTEXT_UNITY_FIXTURE_OUTPUT");
            string version = Environment.GetEnvironmentVariable("SIMCONTEXT_UNITY_FIXTURE_VERSION");
            if (!Application.isBatchMode || String.IsNullOrEmpty(token) || !File.Exists(marker) ||
                !String.Equals(File.ReadAllText(marker), token, StringComparison.Ordinal) ||
                String.IsNullOrEmpty(output) || !Path.IsPathRooted(output) || !Directory.Exists(output) ||
                !String.Equals(version, Application.unityVersion, StringComparison.Ordinal))
                throw new InvalidOperationException("Run only the generated SimContext fixture with the exact installed Editor version.");
            if (AssetDatabase.IsValidFolder(Root + "Data"))
                throw new InvalidOperationException("Choose a fresh disposable fixture project.");

            AssetDatabase.CreateFolder(Root.TrimEnd('/'), "Data");
            var value = ScriptableObject.CreateInstance<AcceptanceNode>();
            AssetDatabase.CreateAsset(value, Data + "Value.asset");
            AssetDatabase.CreateAsset(ScriptableObject.CreateInstance<AcceptanceNode>(), Data + "Decoy.asset");

            // Empty scene and data-only component; avoid intentionally selecting built-in material assets.
            var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            RenderSettings.skybox = null;
            var template = new GameObject("ReviewedPrefab");
            template.AddComponent<SceneAcceptanceComponent>().value = value;
            GameObject prefab = PrefabUtility.SaveAsPrefabAsset(template, Data + "Fixture.prefab");
            UnityEngine.Object.DestroyImmediate(template);
            if (prefab == null || PrefabUtility.InstantiatePrefab(prefab, scene) == null)
                throw new InvalidOperationException("Could not create the fixture prefab instance.");
            if (!EditorSceneManager.SaveScene(scene, Data + "Fixture.unity"))
                throw new InvalidOperationException("Could not save the fixture scene.");
            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh(ImportAssetOptions.ForceSynchronousImport);

            string[] full = { Root + "AcceptanceNode.cs", Root + "SceneAcceptanceComponent.cs",
                Data + "Value.asset", Data + "Decoy.asset", Data + "Fixture.prefab", Data + "Fixture.unity" };
            string[] partial = { full[0], full[1], full[3], full[4], full[5] };
            Capture(output, "scene-full.json", full);
            Capture(output, "scene-partial.json", partial);
            string error = AssetDatabase.MoveAsset(Data + "Fixture.prefab", Data + "Moved.prefab");
            if (!String.IsNullOrEmpty(error))
                throw new InvalidOperationException("Fixture move was not successful.");
            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh(ImportAssetOptions.ForceSynchronousImport);
            full[4] = Data + "Moved.prefab";
            Capture(output, "scene-moved.json", full);
        }
    }
}
