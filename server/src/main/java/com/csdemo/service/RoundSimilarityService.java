package com.csdemo.service;

import com.csdemo.repository.DatabaseRepository;
import org.springframework.stereotype.Service;

import java.sql.*;
import java.util.*;

/** Real-data, explainable similarity search over the existing SQLite replay tables. */
@Service
public class RoundSimilarityService {
  private static final int SAMPLE_SECONDS = 5;
  private static final int[] SAMPLE_OFFSETS = {0, 5, 10, 15};
  private final DatabaseRepository database;

  public RoundSimilarityService(DatabaseRepository database) { this.database = database; }

  public Map<String,Object> search(long matchId, int roundNumber, String scope, int minimumScore, String mode, String side) throws SQLException {
    minimumScore = Math.max(0, Math.min(100, minimumScore));
    String selectedScope = "current".equalsIgnoreCase(scope) ? "current" : "all";
    String selectedSide = switch (String.valueOf(side).toLowerCase(Locale.ROOT)) { case "t" -> "T"; case "ct" -> "CT"; case "all" -> ""; default -> "same"; };
    String selectedMode = switch (String.valueOf(mode).toLowerCase(Locale.ROOT)) {
      case "position", "站位" -> "position";
      case "route", "路线" -> "route";
      case "utility", "道具" -> "utility";
      default -> "overall";
    };
    try (Connection c = database.connection()) {
      MatchRef referenceMatch = match(c, matchId);
      if (referenceMatch == null) throw new SQLException("比赛不存在");
      List<RoundRef> referenceRounds = rounds(c, matchId, referenceMatch.map);
      if (roundNumber < 1 || roundNumber > referenceRounds.size()) throw new SQLException("参考回合不存在");
      RoundRef reference = referenceRounds.get(roundNumber - 1);
      Feature referenceFeature = feature(c, reference);
      List<Map<String,Object>> results = new ArrayList<>();
      List<MatchRef> matches = selectedScope.equals("current") ? List.of(referenceMatch) : matches(c, referenceMatch.map);
      for (MatchRef candidateMatch : matches) {
        for (RoundRef candidate : rounds(c, candidateMatch.id, candidateMatch.map)) {
          if (candidate.matchId == matchId && candidate.roundNumber == roundNumber) continue;
          if ((selectedSide.equals("same") && !reference.side.equals(candidate.side)) || (!selectedSide.isEmpty() && !selectedSide.equals("same") && !selectedSide.equals(candidate.side))) continue;
          Feature candidateFeature = feature(c, candidate);
          Score score = compare(referenceFeature, candidateFeature, selectedMode);
          if (score.total < minimumScore) continue;
          Map<String,Object> row = new LinkedHashMap<>();
          row.put("matchId", candidate.matchId); row.put("round", candidate.roundNumber);
          row.put("map", candidateMatch.map); row.put("server", candidateMatch.server);
          row.put("side", candidate.side); row.put("result", candidate.result);
          row.put("score", score.total); row.put("positionScore", score.position);
          row.put("routeScore", score.route); row.put("utilityScore", score.utility);
          row.put("timingScore", score.timing); row.put("economyScore", score.economy);
          row.put("reason", reason(score)); row.put("featureAvailability", score.availability);
          results.add(row);
        }
      }
      results.sort((a,b) -> Integer.compare((Integer)b.get("score"), (Integer)a.get("score")));
      if (results.size() > 10) results = new ArrayList<>(results.subList(0, 10));
      Map<String,Object> out = new LinkedHashMap<>();
      out.put("reference", Map.of("matchId", matchId, "round", roundNumber, "map", referenceMatch.map, "side", reference.side));
      out.put("scope", selectedScope); out.put("mode", selectedMode); out.put("side", selectedSide); out.put("minimumScore", minimumScore);
      out.put("results", results); out.put("candidateCount", results.size());
      return out;
    }
  }

  private List<MatchRef> matches(Connection c, String map) throws SQLException {
    List<MatchRef> out = new ArrayList<>();
    try (PreparedStatement ps = c.prepareStatement("SELECT id,map_name,COALESCE(server_name,''),COALESCE(final_score_t,0),COALESCE(final_score_ct,0) FROM matches WHERE lower(map_name)=lower(?) ORDER BY id DESC")) {
      ps.setString(1, map); try (ResultSet rs = ps.executeQuery()) { while (rs.next()) out.add(new MatchRef(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getInt(4), rs.getInt(5))); }
    }
    return out;
  }

  private MatchRef match(Connection c, long id) throws SQLException {
    try (PreparedStatement ps = c.prepareStatement("SELECT id,map_name,COALESCE(server_name,''),COALESCE(final_score_t,0),COALESCE(final_score_ct,0) FROM matches WHERE id=?")) {
      ps.setLong(1, id); try (ResultSet rs = ps.executeQuery()) { return rs.next() ? new MatchRef(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getInt(4), rs.getInt(5)) : null; }
    }
  }

  private List<RoundRef> rounds(Connection c, long matchId, String map) throws SQLException {
    List<Long> ends = new ArrayList<>(); List<String> winners = new ArrayList<>();
    try (PreparedStatement ps = c.prepareStatement("SELECT tick,JSON_EXTRACT(data_json,'$.winner') FROM events WHERE match_id=? AND event_name='round_end' AND JSON_EXTRACT(data_json,'$.winner') IN ('T','CT') ORDER BY tick")) {
      ps.setLong(1, matchId); try (ResultSet rs = ps.executeQuery()) { while (rs.next()) { ends.add(rs.getLong(1)); winners.add(rs.getString(2)); } }
    }
    List<RoundRef> out = new ArrayList<>(); long previous = 0;
    for (int i=0;i<ends.size();i++) {
      long end = ends.get(i), start = previous + 1;
      try (PreparedStatement ps = c.prepareStatement("SELECT MIN(tick) FROM events WHERE match_id=? AND event_name='round_freeze_end' AND tick>? AND tick<=? AND COALESCE(is_warmup,0)=0")) {
        ps.setLong(1, matchId); ps.setLong(2, previous); ps.setLong(3, end); try (ResultSet rs = ps.executeQuery()) { if (rs.next() && rs.getObject(1) != null) start = rs.getLong(1); }
      }
      boolean swap = sidesDifferFromFinal(i + 1, ends.size());
      String side = (swap ? "CT" : "T");
      String winner = winners.get(i);
      out.add(new RoundRef(matchId, i + 1, start, end, side, winner)); previous = end;
    }
    return out;
  }

  private Feature feature(Connection c, RoundRef round) throws SQLException {
    List<double[]> positions = new ArrayList<>();
    for (int seconds : SAMPLE_OFFSETS) {
      long target = round.start + seconds * 64L;
      try (PreparedStatement ps = c.prepareStatement("SELECT team_number,AVG(x),AVG(y) FROM player_positions WHERE match_id=? AND tick BETWEEN ? AND ? AND x IS NOT NULL AND y IS NOT NULL GROUP BY team_number")) {
        ps.setLong(1, round.matchId); ps.setLong(2, Math.max(round.start, target - 16)); ps.setLong(3, Math.min(round.end, target + 16));
        try (ResultSet rs = ps.executeQuery()) { double[] sample = {Double.NaN,Double.NaN,Double.NaN,Double.NaN}; while (rs.next()) { int team = rs.getInt(1); if (team == 2) { sample[0]=rs.getDouble(2); sample[1]=rs.getDouble(3); } if (team == 3) { sample[2]=rs.getDouble(2); sample[3]=rs.getDouble(3); } } positions.add(sample); }
      }
    }
    Map<String,Integer> utility = new HashMap<>();
    try (PreparedStatement ps = c.prepareStatement("SELECT event_name,COUNT(*) FROM events WHERE match_id=? AND tick BETWEEN ? AND ? AND event_name IN ('hegrenade_detonate','flashbang_detonate','smokegrenade_detonate','inferno_startburn','decoy_started') GROUP BY event_name")) {
      ps.setLong(1, round.matchId); ps.setLong(2, round.start); ps.setLong(3, round.end); try (ResultSet rs = ps.executeQuery()) { while (rs.next()) utility.put(rs.getString(1), rs.getInt(2)); }
    }
    double firstContact = 30;
    try (PreparedStatement ps = c.prepareStatement("SELECT MIN(tick) FROM kills WHERE match_id=? AND tick BETWEEN ? AND ?")) {
      ps.setLong(1, round.matchId); ps.setLong(2, round.start); ps.setLong(3, round.end); try (ResultSet rs = ps.executeQuery()) { if (rs.next() && rs.getObject(1) != null) firstContact = Math.max(0, (rs.getLong(1)-round.start)/64.0); }
    }
    double economy = 0;
    try (PreparedStatement ps = c.prepareStatement("SELECT AVG(money) FROM player_positions WHERE match_id=? AND tick BETWEEN ? AND ? AND money IS NOT NULL")) {
      ps.setLong(1, round.matchId); ps.setLong(2, round.start); ps.setLong(3, Math.min(round.end, round.start+32)); try (ResultSet rs = ps.executeQuery()) { if (rs.next() && rs.getObject(1) != null) economy = rs.getDouble(1); }
    }
    return new Feature(positions, utility, firstContact, economy);
  }

  private Score compare(Feature a, Feature b, String mode) {
    double position = snapshotScore(a.positions, b.positions), route = routeScore(a.positions, b.positions);
    double utility = jaccard(a.utility, b.utility), timing = clamp01(1 - Math.abs(a.firstContact-b.firstContact)/8.0);
    double economy = a.economy <= 0 || b.economy <= 0 ? 0.5 : clamp01(1 - Math.abs(a.economy-b.economy)/10000.0);
    double[] weights = switch (mode) { case "position" -> new double[]{.65,.1,.1,.1,.05}; case "route" -> new double[]{.1,.65,.1,.1,.05}; case "utility" -> new double[]{.1,.1,.65,.1,.05}; default -> new double[]{.25,.30,.20,.15,.10}; };
    int total = (int)Math.round(100*(weights[0]*position+weights[1]*route+weights[2]*utility+weights[3]*timing+weights[4]*economy));
    return new Score(total,(int)Math.round(position*100),(int)Math.round(route*100),(int)Math.round(utility*100),(int)Math.round(timing*100),(int)Math.round(economy*100),Map.of("position",true,"route",true,"utility",!a.utility.isEmpty()&&!b.utility.isEmpty(),"timing",true,"economy",a.economy>0&&b.economy>0));
  }

  private double snapshotScore(List<double[]> a,List<double[]> b){double sum=0;int n=0;for(int i=0;i<Math.min(a.size(),b.size());i++)for(int t=0;t<4;t+=2){if(Double.isNaN(a.get(i)[t])||Double.isNaN(b.get(i)[t]))continue;double dx=a.get(i)[t]-b.get(i)[t],dy=a.get(i)[t+1]-b.get(i)[t+1];sum+=Math.exp(-Math.sqrt(dx*dx+dy*dy)/900.0);n++;}return n==0?.5:sum/n;}
  private double routeScore(List<double[]> a,List<double[]> b){if(a.size()<2||b.size()<2)return .5;double sum=0;int n=0;for(int i=1;i<Math.min(a.size(),b.size());i++)for(int t=0;t<4;t+=2){if(Double.isNaN(a.get(i)[t])||Double.isNaN(a.get(i-1)[t])||Double.isNaN(b.get(i)[t])||Double.isNaN(b.get(i-1)[t]))continue;double adx=a.get(i)[t]-a.get(i-1)[t],ady=a.get(i)[t+1]-a.get(i-1)[t+1],bdx=b.get(i)[t]-b.get(i-1)[t],bdy=b.get(i)[t+1]-b.get(i-1)[t+1];sum+=Math.exp(-Math.hypot(adx-bdx,ady-bdy)/700.0);n++;}return n==0?.5:sum/n;}
  private double jaccard(Map<String,Integer>a,Map<String,Integer>b){if(a.isEmpty()&&b.isEmpty())return .5;Set<String> keys=new HashSet<>(a.keySet());keys.addAll(b.keySet());double min=0,max=0;for(String k:keys){min+=Math.min(a.getOrDefault(k,0),b.getOrDefault(k,0));max+=Math.max(a.getOrDefault(k,0),b.getOrDefault(k,0));}return max==0?.5:min/max;}
  private String reason(Score s){List<String> values=new ArrayList<>();if(s.position>=80)values.add("开局站位接近");if(s.route>=80)values.add("移动路线相似");if(s.utility>=80)values.add("道具使用接近");if(s.timing>=80)values.add("首次交火节奏接近");if(values.isEmpty())values.add("综合特征存在部分相似");return String.join("，",values);}
  private double clamp01(double v){return Math.max(0,Math.min(1,v));}
  private boolean sidesDifferFromFinal(int roundNumber,int totalRounds){int swaps=roundNumber<=12&&totalRounds>12?1:0;for(int boundary=27;boundary<totalRounds;boundary+=6)if(roundNumber<=boundary)swaps++;return swaps%2==1;}

  private record MatchRef(long id,String map,String server,int scoreT,int scoreCt){}
  private record RoundRef(long matchId,int roundNumber,long start,long end,String side,String result){}
  private record Feature(List<double[]> positions,Map<String,Integer> utility,double firstContact,double economy){}
  private record Score(int total,int position,int route,int utility,int timing,int economy,Map<String,Boolean> availability){}
}
