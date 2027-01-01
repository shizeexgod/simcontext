// SPDX-License-Identifier: MIT
// Runs only in the freshly generated, explicitly selected synthetic test project.
using System;
using System.IO;
using UnityEditor;
using UnityEngine;
using SimContext.EditorBridge;

namespace SimContext.NativeAcceptance
{
    public static class AcceptanceBatch
    {
        private const string Root = "Assets/SimContextNativeFixture/";
        private static AcceptanceNode Create(string name, AcceptanceNode next)
        {
            AcceptanceNode node = ScriptableObject.CreateInstance<AcceptanceNode>();
            node.next = next;
            AssetDatabase.CreateAsset(node, Root + "Data/" + name + ".asset");
            return node;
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
                throw new InvalidOperationException("Fixture assets already exist; choose a new disposable project.");
            AssetDatabase.CreateFolder(Root.TrimEnd('/'), "Data");
            var leaf = Create("Leaf", null);
            var middle = Create("Middle", leaf);
            Create("Root", middle);
            Create("Decoy", null);
            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh(ImportAssetOptions.ForceSynchronousImport);
            string[] full = { Root + "AcceptanceNode.cs", Root + "Data/Root.asset", Root + "Data/Middle.asset",
                Root + "Data/Leaf.asset", Root + "Data/Decoy.asset" };
            string[] partial = { full[0], full[1], full[2], full[4] };
            const string id = "unity-native-acceptance";
            const string name = "Authored Unity direct dependency fixture";
            SelectedAssetCollector.SaveNew(Path.Combine(output, "full.json"),
                SelectedAssetCollector.Encode(SelectedAssetCollector.Capture(full, id, name, true)));
            SelectedAssetCollector.SaveNew(Path.Combine(output, "partial.json"),
                SelectedAssetCollector.Encode(SelectedAssetCollector.Capture(partial, id, name, true)));
        }
    }
}
