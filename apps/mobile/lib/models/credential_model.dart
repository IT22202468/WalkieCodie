class CredentialSummaryModel {
  final String id;
  final String provider;
  final DateTime createdAt;

  const CredentialSummaryModel({
    required this.id,
    required this.provider,
    required this.createdAt,
  });

  factory CredentialSummaryModel.fromJson(Map<String, dynamic> json) {
    return CredentialSummaryModel(
      id: json['id'] as String,
      provider: json['provider'] as String,
      createdAt: DateTime.parse(json['createdAt'] as String),
    );
  }
}
