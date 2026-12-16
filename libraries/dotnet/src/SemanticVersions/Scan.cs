namespace SemanticVersions;

/// <summary>Scanning and comparison of dot-separated identifiers, without allocation.</summary>
internal static class Scan
{
    public const int MaxLength = 256;
    public const long MaxSafeInteger = 9007199254740991L;

    public static bool IsDigit(char c) => (uint)(c - '0') <= 9;

    public static bool IsIdentifierChar(char c) =>
        (uint)(c - '0') <= 9 || (uint)((c | 0x20) - 'a') <= 'z' - 'a' || c == '-';

    /// <summary>
    /// Whether s is a context as REFERENCE.bnf defines it: an optional source, then a name.
    /// <code>
    /// context = [ source ":" ] name
    /// source  = lowercase letter, then lowercase letters, digits or "-"
    /// name    = [ "@" ] segment *( "/" segment )
    /// segment = one or more of A-Z a-z 0-9 "-" "." "_" "~" "+"
    /// </code>
    /// The first ":" ends the source, so a name never contains one.
    /// </summary>
    public static bool ValidContext(ReadOnlySpan<char> s)
    {
        int i = 0;
        int colon = s.IndexOf(':');
        if (colon >= 0)
        {
            if (colon == 0 || s[0] is < 'a' or > 'z') return false;
            for (int k = 1; k < colon; k++)
            {
                char c = s[k];
                if (!(c is >= 'a' and <= 'z' || IsDigit(c) || c == '-')) return false;
            }
            i = colon + 1;
        }
        if (i < s.Length && s[i] == '@') i++;
        int segment = 0; // length of the segment being read
        for (; i < s.Length; i++)
        {
            char c = s[i];
            if (c == '/')
            {
                if (segment == 0) return false;
                segment = 0;
            }
            else if (IsIdentifierChar(c) || c is '.' or '_' or '~' or '+')
            {
                segment++;
            }
            else
            {
                return false;
            }
        }
        return segment > 0;
    }

    /// <summary>"0" or a non-zero digit followed by digits. Returns the end index, or -1.</summary>
    public static int Numeric(ReadOnlySpan<char> s, int i, out long value)
    {
        int start = i;
        long n = 0;
        while (i < s.Length && IsDigit(s[i]))
        {
            if (i - start < 18) n = n * 10 + (s[i] - '0');
            i++;
        }
        int l = i - start;
        value = n;
        if (l == 0 || (l > 1 && s[start] == '0') || l > 16 || n > MaxSafeInteger) return -1;
        return i;
    }

    /// <summary>
    /// Dot-separated identifiers from i. With pre, all-digit identifiers must have no leading zero
    /// and be at most MaxSafeInteger. Returns the end index, or -1.
    /// </summary>
    public static int Identifiers(ReadOnlySpan<char> s, int i, bool pre)
    {
        while (true)
        {
            int id = i;
            bool digits = true;
            while (i < s.Length && IsIdentifierChar(s[i]))
            {
                if (!IsDigit(s[i])) digits = false;
                i++;
            }
            int l = i - id;
            if (l == 0) return -1;
            if (pre && digits)
            {
                if (l > 1 && s[id] == '0') return -1;
                if (l >= 16)
                {
                    long n = 0;
                    for (int k = id; k < i && n <= MaxSafeInteger; k++) n = n * 10 + (s[k] - '0');
                    if (n > MaxSafeInteger) return -1;
                }
            }
            if (i < s.Length && s[i] == '.')
            {
                i++;
                continue;
            }
            return i;
        }
    }

    /// <summary>Numeric identifiers compare numerically and below alphanumeric ones; a longer list wins a tie.</summary>
    public static int Compare(string a, string b)
    {
        if (string.Equals(a, b, StringComparison.Ordinal)) return 0;
        ReadOnlySpan<char> x = a, y = b;
        while (true)
        {
            int i = x.IndexOf('.'), j = y.IndexOf('.');
            var p = i < 0 ? x : x[..i];
            var q = j < 0 ? y : y[..j];
            int c = CompareOne(p, q);
            if (c != 0) return c;
            if (i < 0 && j < 0) return 0;
            if (i < 0) return -1;
            if (j < 0) return 1;
            x = x[(i + 1)..];
            y = y[(j + 1)..];
        }
    }

    /// <summary>
    /// "0" or digits with no leading zero. A build identifier with a leading
    /// zero ("001") is not numeric: it compares as text, so "+001" and "+1"
    /// are different builds.
    /// </summary>
    private static bool IsNumeric(ReadOnlySpan<char> s)
    {
        foreach (char c in s) if (!IsDigit(c)) return false;
        return s.Length == 1 || s[0] != '0';
    }

    private static int CompareOne(ReadOnlySpan<char> a, ReadOnlySpan<char> b)
    {
        bool da = IsNumeric(a), db = IsNumeric(b);
        if (da && db)
        {
            if (a.Length != b.Length) return a.Length < b.Length ? -1 : 1;
        }
        else if (da) return -1;
        else if (db) return 1;
        int c = a.SequenceCompareTo(b);
        return c < 0 ? -1 : c > 0 ? 1 : 0;
    }

    /// <summary>
    /// The channel a comparator's pre-release names: its identifiers without any trailing numeric
    /// ones. Those are a counter, which sets the comparator's bound and is not part of the channel's
    /// name. "rc.2" names "rc", "beta.2.4" names "beta", and "0" names the empty channel, which every
    /// pre-release of the tuple is on. Only trailing numbers are dropped: "rc.1.hotfix" names itself.
    /// </summary>
    public static string PreChannel(string pre)
    {
        int end = pre.Length;
        while (end > 0)
        {
            int dot = pre.LastIndexOf('.', end - 1);
            if (!IsNumeric(pre.AsSpan(dot + 1, end - dot - 1))) break;
            end = Math.Max(dot, 0);
        }
        return pre[..end];
    }

    /// <summary>Identifier-wise prefix: "rc" begins "rc.1" but not "rc1".</summary>
    public static bool StartsWith(string ids, string prefix) =>
        prefix.Length == 0 ||
        (ids.StartsWith(prefix, StringComparison.Ordinal) && (ids.Length == prefix.Length || ids[prefix.Length] == '.'));
}
