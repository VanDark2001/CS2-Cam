package com.csdemo.service;

import com.csdemo.repository.DatabaseRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import java.nio.file.Path;
import java.sql.*;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class PovCapturePlanTest {
  @TempDir Path directory;

  @Test void timeoutTrimRequiresNetworkProofAndPreservesTheNormalFreezeDuration() throws Exception {
    String url="jdbc:sqlite:"+directory.resolve("pause.sqlite3");
    try(Connection c=DriverManager.getConnection(url);Statement s=c.createStatement()) {
      s.execute("CREATE TABLE events(match_id INTEGER,event_name TEXT,data_json TEXT)");
      s.execute("INSERT INTO events VALUES(7,'replay_pause_skip','{\"source\":\"network:CCSGameRules\",\"start_tick\":20798,\"end_tick\":23317,\"freeze_end_tick\":24597,\"normal_freeze_seconds\":20}')");
    }
    DatabaseRepository database=mock(DatabaseRepository.class);
    when(database.connection()).thenAnswer(call->DriverManager.getConnection(url));
    var service=new DemoService(database);
    assertEquals(23317,service.captureStartAfterTimeout(7,20798,34000));
    assertEquals(23317,service.captureStartAfterTimeout(7,22000,34000));
    assertEquals(23317,service.captureStartAfterTimeout(7,23317,34000));
    assertEquals(20798,service.captureStartAfterTimeout(8,20798,34000));
    try(Connection c=DriverManager.getConnection(url);Statement s=c.createStatement()){s.execute("UPDATE events SET data_json=JSON_SET(data_json,'$.normal_freeze_seconds',15)");}
    assertEquals(20798,service.captureStartAfterTimeout(7,20798,34000));
  }

  @Test void deathPlanUsesThisMatchAndRoundAndKeepsSurvivorsAndLateDeathsWithinBoundary() throws Exception {
    String url="jdbc:sqlite:"+directory.resolve("test.sqlite3");
    try(Connection c=DriverManager.getConnection(url);Statement s=c.createStatement()) {
      s.execute("CREATE TABLE kills(match_id INTEGER,tick INTEGER,victim_steamid TEXT)");
      s.execute("INSERT INTO kills VALUES(1,1400,'dead'),(1,1500,'dead'),(2,1320,'survivor'),(1,1250,'survivor'),(1,2001,'survivor'),(1,1990,'late')");
    }
    DatabaseRepository database=mock(DatabaseRepository.class);
    when(database.connection()).thenAnswer(call->DriverManager.getConnection(url));
    var result=new DemoService(database).capturePlayers(List.of(
        Map.of("steamid","dead","captureEndTick",999,"deathTick",999),
        Map.of("steamid","survivor","deathTick",999),
        Map.of("steamid","late")),1,1300,2000);
    assertEquals(1432L,result.get(0).get("captureEndTick"));
    assertEquals(1400L,result.get(0).get("deathTick"));
    assertEquals("death",result.get(0).get("endReason"));
    assertEquals(2000L,result.get(1).get("captureEndTick"));
    assertFalse(result.get(1).containsKey("deathTick"));
    assertEquals(2000L,result.get(2).get("captureEndTick"));
    assertEquals("round_end",result.get(2).get("endReason"));
  }

  @Test void gameTargetUsesStoredDemoPathAndAbsoluteTick() throws Exception {
    Path demo=directory.resolve("本场比赛.dem");java.nio.file.Files.writeString(demo,"fixture");
    String url="jdbc:sqlite:"+directory.resolve("target.sqlite3");
    try(Connection c=DriverManager.getConnection(url);Statement s=c.createStatement()) {
      s.execute("CREATE TABLE matches(id INTEGER,demo_file_path TEXT)");
      try(PreparedStatement ps=c.prepareStatement("INSERT INTO matches VALUES(7,?)")){ps.setString(1,demo.toString());ps.executeUpdate();}
    }
    DatabaseRepository database=mock(DatabaseRepository.class);
    when(database.connection()).thenAnswer(call->DriverManager.getConnection(url));
    DemoService service=new DemoService(database);
    assertEquals(Map.of("demo_path",demo.toString(),"tick",104171L),service.gameTarget(7,104171));
    assertThrows(IllegalArgumentException.class,()->service.gameTarget(7,-1));
    assertThrows(org.springframework.web.server.ResponseStatusException.class,()->service.gameTarget(99,10));
    java.nio.file.Files.delete(demo);
    assertThrows(IllegalStateException.class,()->service.gameTarget(7,10));
  }
}
