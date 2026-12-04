"""Pinned upstream versions: the latest stable release of each project on 2026-10-04."""
AS_OF = "2026-10-04"
K8S = "v1.37.1"
PLAT = "darwin/arm64"  # help text is extracted by running the official client binaries locally

# name -> (version, archive url, checksum url, path of the binary inside the archive or None)
TOOLS = {
    "kubectl": (K8S, f"https://dl.k8s.io/release/{K8S}/bin/darwin/arm64/kubectl",
                f"https://dl.k8s.io/release/{K8S}/bin/darwin/arm64/kubectl.sha256", None),
    "helm": ("v4.3.0", "https://get.helm.sh/helm-v4.3.0-darwin-arm64.tar.gz",
             "https://get.helm.sh/helm-v4.3.0-darwin-arm64.tar.gz.sha256sum", "darwin-arm64/helm"),
    "crictl": ("v1.37.0", "https://github.com/kubernetes-sigs/cri-tools/releases/download/v1.37.0/crictl-v1.37.0-darwin-arm64.tar.gz",
               "https://github.com/kubernetes-sigs/cri-tools/releases/download/v1.37.0/crictl-v1.37.0-darwin-arm64.tar.gz.sha256", "crictl"),
    "etcd": ("v3.7.2", "https://github.com/etcd-io/etcd/releases/download/v3.7.2/etcd-v3.7.2-darwin-arm64.zip",
             "https://github.com/etcd-io/etcd/releases/download/v3.7.2/SHA256SUMS", None),
    "kustomize": ("v5.8.2", "https://github.com/kubernetes-sigs/kustomize/releases/download/kustomize%2Fv5.8.2/kustomize_v5.8.2_darwin_arm64.tar.gz",
                  "https://github.com/kubernetes-sigs/kustomize/releases/download/kustomize%2Fv5.8.2/checksums.txt", "kustomize"),
}

# Text sources, pinned by tag or by the last commit on or before AS_OF.
# key -> (repo, ref, regex of paths to keep)
WEBSITE = "40c4e372076c0a9a55703e0a805f372b4b9b28da"   # kubernetes/website main (serves v1.37) at AS_OF
HELM_WWW = "f2ec2b6efc8570281e220b3587d3df3a01220bc3"  # helm/helm-www main (serves v4) at AS_OF
SOURCES = {
    "website": ("kubernetes/website", WEBSITE,
                r"^content/en/docs/reference/(kubectl/generated/.*\.md|setup-tools/kubeadm/generated/.*\.md|"
                r"command-line-tools-reference/(kube[a-z-]*\.md|feature-gates/.*\.md)|config-api/.*\.md|"
                r"labels-annotations-taints/_index\.md)$"),
    "openapi": ("kubernetes/kubernetes", K8S, r"^api/openapi-spec/v3/.*\.json$"),
    "helm": ("helm/helm-www", HELM_WWW, r"^docs/helm/helm.*\.md$"),
    "etcd": ("etcd-io/etcd", "v3.7.2", r"^(etcdctl|etcdutl)/README\.md$"),
    "crictl": ("kubernetes-sigs/cri-tools", "v1.37.0", r"^docs/crictl\.(md|1)$"),
    "kustomize": ("kubernetes-sigs/kustomize", "kustomize/v5.8.2", r"^site/content/en/docs/Reference/.*\.md$"),
    "nerdctl": ("containerd/nerdctl", "v2.4.1", r"^docs/command-reference\.md$"),
}
# CRD packs: key -> (title, repo, tag, regex of CRD manifests)
CRDS = {
    "gpu-operator": ("NVIDIA GPU Operator", "NVIDIA/gpu-operator", "v26.7.1", r"^deployments/gpu-operator/crds/.*\.yaml$"),
    "nfd": ("Node Feature Discovery", "kubernetes-sigs/node-feature-discovery", "v0.19.0",
            r"^deployment/base/(nfd-crds|noderesourcetopologies-crd)/.*crds?\.yaml$"),
    "dra-gpu": ("NVIDIA DRA Driver for GPUs", "NVIDIA/k8s-dra-driver-gpu", "v0.5.0", r"^deployments/helm/dra-driver-nvidia-gpu/crds/.*\.yaml$"),
    "network-operator": ("NVIDIA Network Operator", "Mellanox/network-operator", "v26.7.0", r"^deployment/network-operator/crds/.*\.yaml$"),
    "prometheus-operator": ("Prometheus Operator", "prometheus-operator/prometheus-operator", "v0.94.1",
                            r"^example/prometheus-operator-crd/.*\.yaml$"),
    "gateway-api": ("Gateway API", "kubernetes-sigs/gateway-api", "v1.6.2", r"^config/crd/standard/.*\.yaml$"),
    "cert-manager": ("cert-manager", "cert-manager/cert-manager", "v1.21.2", r"^deploy/crds/.*\.yaml$"),
    "kueue": ("Kueue", "kubernetes-sigs/kueue", "v0.20.0", r"^config/components/crd/bases/.*\.yaml$"),
}
